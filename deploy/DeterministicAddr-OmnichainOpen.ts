// note run script/validateDeployments.ts before deployment


import { DeployFunction } from 'hardhat-deploy/types'

import {
    deployImplementation,
    deployProxy,
    deployProxyAdmin,
    saveCombinedDeployment,
} from '@layerzerolabs/devtools-evm-hardhat'
import { EndpointId, endpointIdToNetwork } from '@layerzerolabs/lz-definitions'
import { getDeploymentAddressAndAbi } from '@layerzerolabs/lz-evm-sdk-v2'

const contractName = 'OmnichainOpen'
const tokenName = 'OPEN'
const tokenSymbol = 'OPEN'

const deploy: DeployFunction = async (hre) => {
    const { getNamedAccounts } = hre

    // Wallet B — deploys ProxyAdmin + Implementation
    // Wallet A — deploys Proxy (nonce 0 → deterministic address)
    const { proxyDeployer, adminImplDeployer, deployer } = await getNamedAccounts()

    console.log(`Deploying ${contractName} on network: ${hre.network.name}`)
    console.log(`Wallet B (admin + impl) : ${adminImplDeployer}`)
    console.log(`Wallet A (proxy)        : ${proxyDeployer}`)

    const eid = hre.network.config.eid as EndpointId
    const lzNetworkName = endpointIdToNetwork(eid)
    const { address: endpointAddress } = getDeploymentAddressAndAbi(lzNetworkName, 'EndpointV2')

    // ── Wallet A: Deploy ProxyAdmin (nonce 0) ─────────────────────
    console.log('\n[1/3] Deploying ProxyAdmin...')
    const { address: proxyAdminAddress } = await deployProxyAdmin({
        hre,
        deployOptions: {
            from: adminImplDeployer,
            args: [proxyDeployer],      // admin address will be proxyDeployer
            skipIfAlreadyDeployed: true,
        },
        deploymentName: contractName,
    })
    console.log('ProxyAdmin :', proxyAdminAddress)

    // ── Wallet A: Deploy Implementation (nonce 1) ─────────────────
    console.log('\n[2/3] Deploying Implementation...')
    const { address: implementationAddress } = await deployImplementation({
        hre,
        deployOptions: {
            from: adminImplDeployer,
            args: [endpointAddress],
            skipIfAlreadyDeployed: true,
            contract: contractName,
        },
        deploymentName: contractName,
    })
    console.log('Implementation :', implementationAddress)

    // ── Wallet B: Deploy Proxy (nonce 0 → 0xaa) ───────────────────
    console.log('\n[3/3] Deploying Proxy...')
    const initializeData = new hre.ethers.utils.Interface([
        'function initialize(string memory name, string memory symbol, address delegate)',
    ]).encodeFunctionData('initialize', [tokenName, tokenSymbol, deployer])  // deployer = PRIVATE_KEY_A, same as OFTAdapter owner → wiring works

    const { address: proxyAddress } = await deployProxy({
        hre,
        deployOptions: {
            from: proxyDeployer,
            args: [implementationAddress, proxyAdminAddress, initializeData],
            skipIfAlreadyDeployed: true,
        },
        deploymentName: contractName,
    })
    console.log('Proxy :', proxyAddress)

    await saveCombinedDeployment({ hre, deploymentName: contractName })

    // ── Summary ───────────────────────────────────────────────────
    console.log('\n=== Deployment Summary ===')
    console.log('ProxyAdmin     :', proxyAdminAddress)
    console.log('Implementation :', implementationAddress)
    console.log('Proxy          :', proxyAddress)
}

deploy.tags = ['DeterministicAddr-OmnichainOpen']

export default deploy