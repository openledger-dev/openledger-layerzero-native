import 'dotenv/config'

import '@openzeppelin/hardhat-upgrades'
import 'hardhat-deploy'
import '@nomiclabs/hardhat-waffle'
import 'hardhat-deploy-ethers'
import 'hardhat-contract-sizer'
import '@nomiclabs/hardhat-ethers'
import '@layerzerolabs/toolbox-hardhat'

import 'solidity-coverage'
import 'hardhat-gas-reporter'
import 'hardhat-storage-layout'

import { HardhatUserConfig, HttpNetworkAccountsUserConfig } from 'hardhat/types'

import { EndpointId } from '@layerzerolabs/lz-definitions'

import './tasks/sendOFT'
import './tasks/checkBalance'
import './type-extensions'

// Set your preferred authentication method
//
// If you prefer using a mnemonic, set a MNEMONIC environment variable
// to a valid mnemonic
const MNEMONIC = process.env.MNEMONIC

// If you prefer to be authenticated using a private key, set a PRIVATE_KEY environment variable
const PRIVATE_KEY_A = process.env.PRIVATE_KEY_A  // Wallet A — proxy
const PRIVATE_KEY_B = process.env.PRIVATE_KEY_B  // Wallet B — admin + impl  

const accounts: HttpNetworkAccountsUserConfig | undefined = MNEMONIC
    ? { mnemonic: MNEMONIC }
    : PRIVATE_KEY_A && PRIVATE_KEY_B
      ? [PRIVATE_KEY_A, PRIVATE_KEY_B]
      : undefined

if (accounts == null) {
    console.warn(
        'Could not find MNEMONIC or PRIVATE_KEYs environment variables. It will not be possible to execute transactions in your example.'
    )
}

const config: HardhatUserConfig = {
    paths: {
        cache: 'cache/hardhat',
    },
    solidity: {
        compilers: [
            {
                version: '0.8.34',
                settings: {
                    optimizer: {
                        enabled: true,
                        runs: 200,
                    },
                    evmVersion: "cancun"
                },
            },
        ],
    },
    networks: {
        'openledger': {
            eid: EndpointId.OPENLEDGER_V2_MAINNET,
            url: process.env.RPC_URL_OPENLEDGER || "https://rpc.openledger.xyz",
            accounts,
            // safeConfig: {
            //     safeUrl: "<safe-transaction-url>",
            //     safeAddress: "<multisig-address>""
            // }
        },
        'base': {
            eid: EndpointId.BASE_V2_MAINNET,
            url: process.env.RPC_URL_BASE,
            accounts,
            //safeConfig: {
            //     safeUrl: "safe-transaction-url",
            //     safeAddress: "<multisig-address>"
            // }
        },
        'polygon': {
            eid: EndpointId.POLYGON_V2_MAINNET,
            url: process.env.RPC_URL_POLYGON,
            accounts,
            // safeConfig: {
            //     safeUrl: "safe-transaction-url",
            //     safeAddress: "<multisig-address>"
            // }
        },
        hardhat: {
            // Need this for testing because TestHelperOz5.sol is exceeding the compiled contract size limit
            allowUnlimitedContractSize: true,
        },
    },
    namedAccounts: {
        adminImplDeployer: {
            default: 1,  // PRIVATE_KEY_B — deploys ProxyAdmin + Implementation
        },
        proxyDeployer: {
            default: 0,  // PRIVATE_KEY_A — deploys Proxy (nonce 0 → deterministic address)
        },
        deployer: { default: 0 },  // PRIVATE_KEY_A — general deployer (OpenOFTAdapter etc.)
    },
    layerZero: {
        // You can tell hardhat toolbox not to include any deployments (hover over the property name to see full docs)
        deploymentSourcePackages: [],
        // You can tell hardhat not to include any artifacts either
        // artifactSourcePackages: [],
    },
    gasReporter: {
        enabled: process.env.REPORT_GAS === 'true',
        currency: 'USD',
        outputFile: 'gas-report.txt',
        noColors: true,
        excludeContracts: ['OmnichainOpenV2Mock','MyOFTUpgradeableMock','MyNativeOFTAdapterMock','MyERC20Mock','EIP3009'],
    },
}

// solidity-coverage does not ship TypeScript types, so coverageProvider must be set outside the typed config
;(config as any).coverageProvider = 'solc'

export default config
