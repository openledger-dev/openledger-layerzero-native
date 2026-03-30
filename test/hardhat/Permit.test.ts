import { SignerWithAddress } from '@nomiclabs/hardhat-ethers/signers'
import { expect } from 'chai'
import { Contract, ContractFactory } from 'ethers'
import { deployments, ethers, upgrades } from 'hardhat'

describe('OmnichainOpen Permit Test', () => {
    let MyOFT: ContractFactory
    let EndpointV2Mock: ContractFactory
    let owner: SignerWithAddress
    let spender: SignerWithAddress
    let endpointOwner: SignerWithAddress
    let token: Contract
    let mockEndpointV2: Contract

    const TOKEN_NAME = 'OmnichainOpen'
    const TOKEN_SYMBOL = 'OPEN'

    before(async function () {
        MyOFT = await ethers.getContractFactory('OmnichainOpen')

        const signers = await ethers.getSigners()
        ;[owner, spender, endpointOwner] = signers

        const EndpointV2MockArtifact = await deployments.getArtifact('EndpointV2Mock')
        EndpointV2Mock = new ContractFactory(EndpointV2MockArtifact.abi, EndpointV2MockArtifact.bytecode, endpointOwner)
    })

    beforeEach(async function () {
        mockEndpointV2 = await EndpointV2Mock.deploy(1)

        token = await upgrades.deployProxy(MyOFT, [TOKEN_NAME, TOKEN_SYMBOL, owner.address], {
            initializer: 'initialize',
            constructorArgs: [mockEndpointV2.address],
            unsafeAllow: ['constructor', 'state-variable-immutable', 'missing-initializer', 'missing-initializer-call'],
        })
    })

    async function buildPermitSignature(
        signer: SignerWithAddress,
        ownerAddr: string,
        spenderAddr: string,
        value: ReturnType<typeof ethers.utils.parseEther>,
        deadline: ethers.BigNumber,
        nonce?: ReturnType<typeof ethers.BigNumber.from>
    ) {
        const actualNonce = nonce ?? (await token.nonces(ownerAddr))
        const chainId = (await ethers.provider.getNetwork()).chainId

        const domain = {
            name: await token.name(),
            version: '1',
            chainId,
            verifyingContract: token.address,
        }

        const types = {
            Permit: [
                { name: 'owner', type: 'address' },
                { name: 'spender', type: 'address' },
                { name: 'value', type: 'uint256' },
                { name: 'nonce', type: 'uint256' },
                { name: 'deadline', type: 'uint256' },
            ],
        }

        const message = { owner: ownerAddr, spender: spenderAddr, value, nonce: actualNonce, deadline }

        const sig = await signer._signTypedData(domain, types, message)
        return ethers.utils.splitSignature(sig)
    }

    it('should return correct DOMAIN_SEPARATOR', async () => {
        const chainId = (await ethers.provider.getNetwork()).chainId
        const expected = ethers.utils._TypedDataEncoder.hashDomain({
            name: TOKEN_NAME,
            version: '1',
            chainId,
            verifyingContract: token.address,
        })
        expect(await token.DOMAIN_SEPARATOR()).to.equal(expected)
    })

    it('should permit and update allowance', async () => {
        const value = ethers.utils.parseEther('100')
        const deadline = ethers.constants.MaxUint256

        const { v, r, s } = await buildPermitSignature(owner, owner.address, spender.address, value, deadline)

        await token.permit(owner.address, spender.address, value, deadline, v, r, s)

        expect(await token.allowance(owner.address, spender.address)).to.equal(value)
    })

    it('should increment nonce after permit', async () => {
        const value = ethers.utils.parseEther('50')
        const deadline = ethers.constants.MaxUint256

        const nonceBefore = await token.nonces(owner.address)
        const { v, r, s } = await buildPermitSignature(owner, owner.address, spender.address, value, deadline)

        await token.permit(owner.address, spender.address, value, deadline, v, r, s)

        expect(await token.nonces(owner.address)).to.equal(nonceBefore.add(1))
    })

    it('should revert when reusing a permit signature (nonce replay)', async () => {
        const value = ethers.utils.parseEther('100')
        const deadline = ethers.constants.MaxUint256

        const { v, r, s } = await buildPermitSignature(owner, owner.address, spender.address, value, deadline)

        await token.permit(owner.address, spender.address, value, deadline, v, r, s)

        // Replaying the same signature must fail since nonce is now stale
        await expect(token.permit(owner.address, spender.address, value, deadline, v, r, s)).to.be.reverted
    })

    it('should revert on expired deadline', async () => {
        const value = ethers.utils.parseEther('100')
        const deadline = ethers.BigNumber.from(1) // timestamp already in the past

        const { v, r, s } = await buildPermitSignature(owner, owner.address, spender.address, value, deadline)

        await expect(token.permit(owner.address, spender.address, value, deadline, v, r, s)).to.be.reverted
    })

    it('should revert on invalid signer', async () => {
        const value = ethers.utils.parseEther('100')
        const deadline = ethers.constants.MaxUint256

        // Sign with spender instead of owner
        const { v, r, s } = await buildPermitSignature(spender, owner.address, spender.address, value, deadline)

        await expect(token.permit(owner.address, spender.address, value, deadline, v, r, s)).to.be.reverted
    })

    it('should allow spender to transferFrom after permit', async () => {
        // Mint tokens via mock upgrade pattern — use the mock contract that has mint
        const MyOFTUpgradeableMock = await ethers.getContractFactory('MyOFTUpgradeableMock')
        const mockToken = await upgrades.upgradeProxy(token.address, MyOFTUpgradeableMock, {
            constructorArgs: [mockEndpointV2.address],
            unsafeAllow: ['constructor', 'state-variable-immutable', 'missing-initializer', 'missing-initializer-call'],
        })

        const mintAmount = ethers.utils.parseEther('200')
        await mockToken.mint(owner.address, mintAmount)

        const value = ethers.utils.parseEther('100')
        const deadline = ethers.constants.MaxUint256

        const { v, r, s } = await buildPermitSignature(owner, owner.address, spender.address, value, deadline)
        await token.permit(owner.address, spender.address, value, deadline, v, r, s)

        const balanceBefore = await token.balanceOf(spender.address)
        await token.connect(spender).transferFrom(owner.address, spender.address, value)
        const balanceAfter = await token.balanceOf(spender.address)

        expect(balanceAfter).to.equal(balanceBefore.add(value))
        expect(await token.allowance(owner.address, spender.address)).to.equal(0)
    })
})
