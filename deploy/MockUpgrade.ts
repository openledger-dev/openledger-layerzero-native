import { type DeployFunction } from 'hardhat-deploy/types'
import { type EndpointId, endpointIdToNetwork } from '@layerzerolabs/lz-definitions'
import { getDeploymentAddressAndAbi } from '@layerzerolabs/lz-evm-sdk-v2'
import { deployImplementation, saveCombinedDeployment } from '@layerzerolabs/devtools-evm-hardhat'

const CONTRACT_V1 = 'OmnichainOpen'
const CONTRACT_V2 = 'OmnichainOpenV2Mock'
// const REINITIALIZER_FN = 'initializeV2' // removed from contract — no reinitializer in V2

const deploy: DeployFunction = async (hre) => {
    const { getNamedAccounts } = hre
    const { proxyDeployer,adminImplDeployer,  } = await getNamedAccounts()

    console.log(`Upgrading ${CONTRACT_V1} → ${CONTRACT_V2} on network: ${hre.network.name}`)
    console.log(`Wallet B (impl deployer)     : ${adminImplDeployer}`)
    console.log(`Wallet A (proxy admin owner) : ${proxyDeployer}`)

    // ── Load existing deployment ───────────────────────────────────
    const proxyDeployment      = await hre.deployments.get(`${CONTRACT_V1}_Proxy`)
    const proxyAdminDeployment = await hre.deployments.get(`${CONTRACT_V1}_ProxyAdmin`)

    const proxyAddress      = proxyDeployment.address
    const proxyAdminAddress = proxyAdminDeployment.address

    console.log('\nProxy      :', proxyAddress)
    console.log('ProxyAdmin :', proxyAdminAddress)

    // ── Guard: verify V2 artifact exists ──────────────────────────
    const v2Artifact = await hre.artifacts.readArtifact(CONTRACT_V2).catch(() => null)
    if (!v2Artifact) {
        throw new Error(`Artifact not found for "${CONTRACT_V2}". Run: pnpm hardhat compile`)
    }
    // const hasReinitializer = v2Artifact.abi.some(
    //     (entry: any) => entry.type === 'function' && entry.name === REINITIALIZER_FN
    // )
    // if (!hasReinitializer) {
    //     throw new Error(
    //         `"${REINITIALIZER_FN}()" not found in ${CONTRACT_V2} ABI. ` +
    //         `Ensure it is declared as reinitializer(2) in the contract.`
    //     )
    // }

    // ── Wallet B: Deploy V2 Implementation ────────────────────────
    console.log(`\n[1/2] Deploying ${CONTRACT_V2} Implementation...`)

    const eid = hre.network.config.eid as EndpointId
    const lzNetworkName = endpointIdToNetwork(eid)
    const { address: endpointAddress } = getDeploymentAddressAndAbi(lzNetworkName, 'EndpointV2')

    const { address: v2ImplementationAddress } = await deployImplementation({
        hre,
        deployOptions: {
            from: adminImplDeployer,
            args: [endpointAddress],
            skipIfAlreadyDeployed: false,
            contract: CONTRACT_V2,
        },
        deploymentName: CONTRACT_V1,
    })
    console.log(`${CONTRACT_V2} Implementation :`, v2ImplementationAddress)

    // ── Wallet A: upgradeAndCall (proxyDeployer owns ProxyAdmin) ──
    console.log('\n[2/2] Upgrading proxy...')

    const signerA = await hre.ethers.getSigner(proxyDeployer)

    const proxyAdmin = new hre.ethers.Contract(
        proxyAdminAddress,
        ['function upgrade(address proxy, address implementation) external'],
        signerA
    )

    // No reinitializer — use upgrade() (no delegate call, OZ v4 proxy pattern)
    // const initData = new hre.ethers.utils.Interface([
    //     `function ${REINITIALIZER_FN}()`,
    // ]).encodeFunctionData(REINITIALIZER_FN, [])

    let tx: any
    try {
        tx = await proxyAdmin.upgrade(proxyAddress, v2ImplementationAddress)
        await tx.wait()
    } catch (err: any) {
        throw new Error(`upgrade failed: ${err?.reason ?? err?.message ?? err}`)
    }
    console.log('Upgrade tx :', tx.hash)

    // ── Verify version on proxy ────────────────────────────────────
    const proxy = new hre.ethers.Contract(
        proxyAddress,
        ['function version() public pure returns (string memory)'],
        signerA
    )
    const version = await proxy.version().catch(() => 'version() not available')
    console.log('Version after upgrade :', version)

    // ── Refresh combined deployment record ────────────────────────
    await saveCombinedDeployment({ hre, deploymentName: CONTRACT_V1 })
    console.log(`Combined deployment record "${CONTRACT_V1}" refreshed.`)

    // ── Summary ───────────────────────────────────────────────────
    console.log('\n=== Upgrade Summary ===')
    console.log(`${CONTRACT_V1} → ${CONTRACT_V2}`)
    console.log('ProxyAdmin        :', proxyAdminAddress)
    console.log('V2 Implementation :', v2ImplementationAddress)
    console.log('Proxy (unchanged) :', proxyAddress)
    console.log('Version           :', version)
}

deploy.tags = ['MockUpgrade']
deploy.dependencies = ['DeterministicAddr-OmnichainOpen']   // ensures proxy is deployed first

export default deploy
