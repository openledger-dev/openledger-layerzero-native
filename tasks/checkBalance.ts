import { task, types } from 'hardhat/config'
import { HardhatRuntimeEnvironment } from 'hardhat/types'
import { ethers } from 'ethers'

/**
 * Usage:
 *   # All configured networks (no --network flag)
 *   pnpm hardhat check:balance --address 0x123...
 *
 *   # Single network
 *   pnpm hardhat check:balance --address 0x123... --network polygon
 *   pnpm hardhat check:balance --address 0x123... --network base
 *   pnpm hardhat check:balance --address 0x123... --network openledger
 */

const ERC20_ABI = [
    'function balanceOf(address account) external view returns (uint256)',
    'function decimals() external view returns (uint8)',
    'function symbol() external view returns (string)',
    'function name() external view returns (string)',
]

// Networks to skip when running across all
const SKIP_NETWORKS = new Set(['hardhat', 'localhost'])

async function checkNetwork(
    networkName: string,
    rpcUrl: string,
    checksummed: string,
    deploymentsPath: string
) {
    console.log(`\n${'═'.repeat(55)}`)
    console.log(`  Network : ${networkName}`)
    console.log(`  Address : ${checksummed}`)
    console.log('═'.repeat(55))

    const provider = new ethers.providers.JsonRpcProvider(rpcUrl)

    // ── Native balance ──────────────────────────────────────
    try {
        const nativeWei = await provider.getBalance(checksummed)
        const nativeEth = ethers.utils.formatEther(nativeWei)
        console.log(`  Native  : ${nativeEth} OPEN  (${nativeWei.toString()} wei)`)
    } catch (err: any) {
        console.log(`  Native  : failed to fetch  (${err?.message ?? err})`)
    }

    // ── Token balance from deployment file ──────────────────
    // openledger: NativeOFTAdapter wraps native Open — no ERC20 balanceOf.
    //   Show adapter's locked Open (= total bridged out) instead.
    // other chains: OmnichainOpen is a standard ERC20 upgradeable proxy.
    const isAdapter = networkName === 'openledger'
    const contractName = isAdapter ? 'OpenOFTAdapter' : 'OmnichainOpen'

    let contractAddress: string | undefined
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const dep = require(`${deploymentsPath}/${networkName}/${contractName}.json`)
        contractAddress = dep.address
    } catch {
        console.log(`  Token   : no deployment found for "${contractName}" on ${networkName}`)
        return
    }

    if (isAdapter) {
        // NativeOFTAdapter — native token locked in adapter = total bridged out
        try {
            const lockedWei = await provider.getBalance(contractAddress!)
            const lockedEth = ethers.utils.formatEther(lockedWei)
            console.log(`  Adapter : ${contractAddress}  (NativeOFTAdapter — wraps native OPEN)`)
            console.log(`  Locked  : ${lockedEth} OPEN locked in adapter  (${lockedWei.toString()} wei)`)
            console.log(`  Note    : user balance = Native OPEN shown above`)
        } catch (err: any) {
            console.log(`  Adapter : failed to fetch locked balance  (${err?.message ?? err})`)
        }
        return
    }

    const token = new ethers.Contract(contractAddress!, ERC20_ABI, provider)
    try {
        const [rawBalance, decimals, symbol, name] = await Promise.all([
            token.balanceOf(checksummed),
            token.decimals(),
            token.symbol(),
            token.name(),
        ])
        const formatted = ethers.utils.formatUnits(rawBalance, decimals)
        console.log(`  Token   : ${name} (${symbol})`)
        console.log(`  Contract: ${contractAddress}`)
        console.log(`  Balance : ${formatted} ${symbol}  (${rawBalance.toString()} raw)`)
    } catch (err: any) {
        console.log(`  Token   : failed to read balance from ${contractAddress}`)
        console.log(`            ${err?.reason ?? err?.message ?? err}`)
    }
}

task('check:balance', 'Check native + OFT token balance for an address across all (or one) network(s)')
    .addParam('address', 'Wallet address to check', undefined, types.string)
    .setAction(async (args: { address: string }, hre: HardhatRuntimeEnvironment) => {
        const { address } = args

        if (!ethers.utils.isAddress(address)) {
            throw new Error(`Invalid address: ${address}`)
        }

        const checksummed = ethers.utils.getAddress(address)
        const currentNetwork = hre.network.name
        const deploymentsPath = hre.config.paths.root + '/deployments'

        // ── Single network (--network flag provided) ────────
        if (!SKIP_NETWORKS.has(currentNetwork)) {
            const rpcUrl = (hre.network.config as any).url
            if (!rpcUrl) throw new Error(`No RPC URL configured for network "${currentNetwork}"`)
            await checkNetwork(currentNetwork, rpcUrl, checksummed, deploymentsPath)
            console.log()
            return
        }

        // ── All networks (no --network flag → hardhat default) ──
        console.log(`\nChecking all configured networks for ${checksummed}...`)

        const networkEntries = Object.entries(hre.config.networks).filter(
            ([name]) => !SKIP_NETWORKS.has(name)
        )

        if (networkEntries.length === 0) {
            console.log('No external networks configured in hardhat.config.ts')
            return
        }

        for (const [networkName, networkConfig] of networkEntries) {
            const rpcUrl = (networkConfig as any).url
            if (!rpcUrl || rpcUrl === 'test') {
                console.log(`\n  [${networkName}] skipped — no RPC URL set in .env`)
                continue
            }
            await checkNetwork(networkName, rpcUrl, checksummed, deploymentsPath)
        }

        console.log()
    })
