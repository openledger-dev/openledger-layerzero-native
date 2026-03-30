/**
 * Pre-deployment address predictor.
 *
 * Fetches the current nonce of each deployer wallet on every chain and prints
 * the contract addresses that WOULD be created at each nonce.
 *
 * Warns if Wallet A (PROXY_DEPLOYER) nonce is not 0 on a chain — the Proxy
 * address will differ from the nonce-0 prediction.
 *
 * Address derivation (nonce-based CREATE):
 *   Proxy          — Wallet A (PRIVATE_KEY_A) at nonce 0
 *   ProxyAdmin     — Wallet B (PRIVATE_KEY_B) at nonce 0
 *   Implementation — Wallet B (PRIVATE_KEY_B) at nonce 1
 *
 * Usage:
 *   npx ts-node scripts/validateDeployments.ts
 */

import 'dotenv/config'
import { ethers } from 'ethers'

const NETWORKS: Record<string, { rpcVar: string }> = {
    'openledger': { rpcVar: 'RPC_URL_OPENLEDGER' },
    'base':       { rpcVar: 'RPC_URL_BASE' },
    'polygon':    { rpcVar: 'RPC_URL_POLYGON' },
}

function predictAt(deployer: string, nonce: number): string {
    return ethers.utils.getContractAddress({ from: deployer, nonce })
}

async function main() {
    const privateKeyA = process.env.PRIVATE_KEY_A
    const privateKeyB = process.env.PRIVATE_KEY_B
    if (!privateKeyA) throw new Error('PRIVATE_KEY_A not set in .env')
    if (!privateKeyB) throw new Error('PRIVATE_KEY_B not set in .env')

    const walletA = new ethers.Wallet(privateKeyA).address  // PROXY_DEPLOYER
    const walletB = new ethers.Wallet(privateKeyB).address  // ADMIN_IMPL_DEPLOYER

    console.log('\nWallet A (PROXY_DEPLOYER)      :', walletA)
    console.log('Wallet B (ADMIN_IMPL_DEPLOYER) :', walletB)

    for (const [network, { rpcVar }] of Object.entries(NETWORKS)) {
        console.log(`\n${'─'.repeat(60)}`)
        console.log(`  ${network}`)
        console.log('─'.repeat(60))

        const rpcUrl = process.env[rpcVar]
        if (!rpcUrl) {
            console.log(`  SKIP — ${rpcVar} not set in .env`)
            continue
        }

        const provider = new ethers.providers.JsonRpcProvider(rpcUrl)
        const [nonceA, nonceB] = await Promise.all([
            provider.getTransactionCount(walletA),
            provider.getTransactionCount(walletB),
        ])

        console.log(`  Wallet A nonce : ${nonceA}${nonceA !== 0 ? '  *** WARNING: not 0 — Proxy address will NOT match nonce-0 prediction' : ''}`)
        console.log(`  Wallet B nonce : ${nonceB}`)
        console.log()
        console.log(`  Proxy        (Wallet A, nonce 0) : ${predictAt(walletA, 0)}`)
        console.log(`  ProxyAdmin   (Wallet B, nonce 0) : ${predictAt(walletB, 0)}`)
        console.log(`  Impl         (Wallet B, nonce 1) : ${predictAt(walletB, 1)}`)

        if (nonceA !== 0) {
            console.log()
            console.log(`  Actual Proxy if deployed now (Wallet A, nonce ${nonceA}) : ${predictAt(walletA, nonceA)}`)
        }
    }

    console.log('\n' + '─'.repeat(60) + '\n')
}

main().catch((err) => {
    console.error(err)
    process.exit(1)
})
