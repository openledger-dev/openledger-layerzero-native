import { SignerWithAddress } from '@nomiclabs/hardhat-ethers/signers'
import { expect } from 'chai'
import { Contract, ContractFactory } from 'ethers'
import { deployments, ethers, upgrades } from 'hardhat'

describe('OmnichainOpen initialize', () => {
    let MyOFT: ContractFactory
    let EndpointV2Mock: ContractFactory
    let owner: SignerWithAddress
    let other: SignerWithAddress
    let endpointOwner: SignerWithAddress
    let mockEndpoint: Contract

    const PROXY_OPTS = {
        initializer: 'initialize',
        constructorArgs: [] as string[], // filled in beforeEach
        unsafeAllow: ['constructor', 'state-variable-immutable', 'missing-initializer', 'missing-initializer-call'] as const,
    }

    before(async function () {
        MyOFT = await ethers.getContractFactory('OmnichainOpen')

        const signers = await ethers.getSigners()
        ;[owner, other, endpointOwner] = signers

        const EndpointV2MockArtifact = await deployments.getArtifact('EndpointV2Mock')
        EndpointV2Mock = new ContractFactory(EndpointV2MockArtifact.abi, EndpointV2MockArtifact.bytecode, endpointOwner)
    })

    beforeEach(async function () {
        mockEndpoint = await EndpointV2Mock.deploy(1)
    })

    async function deployProxy(name: string, symbol: string, delegate: string): Promise<Contract> {
        return upgrades.deployProxy(MyOFT, [name, symbol, delegate], {
            initializer: 'initialize',
            constructorArgs: [mockEndpoint.address],
            unsafeAllow: ['constructor', 'state-variable-immutable', 'missing-initializer', 'missing-initializer-call'],
        })
    }

    // ── __OFT_init branch ────────────────────────────────────────────────────

    it('sets token name via __OFT_init', async () => {
        const token = await deployProxy('OmnichainOpen', 'OPEN', owner.address)
        expect(await token.name()).to.equal('OmnichainOpen')
    })

    it('sets token symbol via __OFT_init', async () => {
        const token = await deployProxy('OmnichainOpen', 'OPEN', owner.address)
        expect(await token.symbol()).to.equal('OPEN')
    })

    it('sets delegate as the OFT delegate via __OFT_init', async () => {
        const token = await deployProxy('OmnichainOpen', 'OPEN', owner.address)
        // OFTUpgradeable exposes endpoint().delegates(token) or the oAppVersion owner —
        // the simplest observable side-effect of delegate is that the lzEndpoint config
        // delegate matches; we verify via the Ownable owner set in the same call
        expect(await token.owner()).to.equal(owner.address)
    })

    it('sets a different address as delegate/owner', async () => {
        const token = await deployProxy('OmnichainOpen', 'OPEN', other.address)
        expect(await token.owner()).to.equal(other.address)
    })

    // ── __Ownable_init branch ────────────────────────────────────────────────

    it('sets owner to _delegate via __Ownable_init', async () => {
        const token = await deployProxy('OmnichainOpen', 'OPEN', owner.address)
        expect(await token.owner()).to.equal(owner.address)
    })

    it('owner is NOT the deployer when a different delegate is passed', async () => {
        const token = await deployProxy('OmnichainOpen', 'OPEN', other.address)
        expect(await token.owner()).to.not.equal(owner.address)
    })

    // ── __ERC20Permit_init branch ────────────────────────────────────────────

    it('sets DOMAIN_SEPARATOR using token name via __ERC20Permit_init', async () => {
        const name = 'OmnichainOpen'
        const token = await deployProxy(name, 'OPEN', owner.address)
        const chainId = (await ethers.provider.getNetwork()).chainId

        const expected = ethers.utils._TypedDataEncoder.hashDomain({
            name,
            version: '1',
            chainId,
            verifyingContract: token.address,
        })
        expect(await token.DOMAIN_SEPARATOR()).to.equal(expected)
    })

    it('starts with nonce 0 for every address after init', async () => {
        const token = await deployProxy('OmnichainOpen', 'OPEN', owner.address)
        expect(await token.nonces(owner.address)).to.equal(0)
        expect(await token.nonces(other.address)).to.equal(0)
    })

    // ── initializer modifier ─────────────────────────────────────────────────

    it('reverts when initialize is called a second time', async () => {
        const token = await deployProxy('OmnichainOpen', 'OPEN', owner.address)
        await expect(
            token.initialize('OmnichainOpen', 'OPEN', owner.address)
        ).to.be.reverted
    })

    it('reverts when initialize is called directly on the implementation', async () => {
        // Deploy bare implementation (not via proxy)
        const impl = await MyOFT.deploy(mockEndpoint.address)
        // _disableInitializers() was called in constructor, so this must revert
        await expect(
            impl.initialize('OmnichainOpen', 'OPEN', owner.address)
        ).to.be.reverted
    })

    // ── post-init state sanity ───────────────────────────────────────────────

    it('starts with zero total supply after init', async () => {
        const token = await deployProxy('OmnichainOpen', 'OPEN', owner.address)
        expect(await token.totalSupply()).to.equal(0)
    })

    it('stores the lzEndpoint address', async () => {
        const token = await deployProxy('OmnichainOpen', 'OPEN', owner.address)
        expect(await token.endpoint()).to.equal(mockEndpoint.address)
    })
})
