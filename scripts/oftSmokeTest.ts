/**
 * Single-chain OFT smoke test — no cross-chain communication.
 *
 * Runs on base or polygon (not openledger — that is a NativeOFTAdapter
 * with no ERC20 to test. Native OPEN is held by users, not minted by the OFT.)
 *
 * READ checks (always run):
 *   name, symbol, decimals, totalSupply, balanceOf, nonces, DOMAIN_SEPARATOR,
 *   owner, endpoint, sharedDecimals, approvalRequired, oftVersion, peers, enforcedOptions
 *
 * WRITE checks (require balance > 0):
 *   transfer (1 unit to self), approve + allowance, transferFrom (1 unit via allowance),
 *   permit (EIP-2612 gasless approval)
 *
 * Flags:
 *   --network base | polygon            (required)
 *   --send-all-to 0xAddress             (optional: transfer full balance to another address)
 *
 * Usage:
 *   npx ts-node scripts/oftSmokeTest.ts --network base
 *   npx ts-node scripts/oftSmokeTest.ts --network polygon --send-all-to 0xABC...
 */

import 'dotenv/config'
import * as fs from 'fs'
import * as path from 'path'
import { ethers } from 'ethers'

// ── Network config ─────────────────────────────────────────────────────────

const CHAINS: Record<string, {
    eid: number
    rpcVar: string
    endpoint: string
    contractFile: string
    peerEids: number[]
}> = {
    'base': {
        eid: 30184,
        rpcVar: 'RPC_URL_BASE',
        endpoint: '0x1a44076050125825900e736c501f859c50fE728c',
        contractFile: 'OmnichainOpen_Proxy',
        peerEids: [30392, 30109],
    },
    'polygon': {
        eid: 30109,
        rpcVar: 'RPC_URL_POLYGON',
        endpoint: '0x1a44076050125825900e736c501f859c50fE728c',
        contractFile: 'OmnichainOpen_Proxy',
        peerEids: [30392, 30184],
    },
}

const EID_LABEL: Record<number, string> = {
    30392: 'openledger',
    30184: 'base',
    30109: 'polygon',
}

// ── ABI ────────────────────────────────────────────────────────────────────

const OFT_ABI = [
    // ERC20
    'function name() view returns (string)',
    'function symbol() view returns (string)',
    'function decimals() view returns (uint8)',
    'function totalSupply() view returns (uint256)',
    'function balanceOf(address account) view returns (uint256)',
    'function transfer(address to, uint256 amount) returns (bool)',
    'function approve(address spender, uint256 amount) returns (bool)',
    'function allowance(address owner, address spender) view returns (uint256)',
    'function transferFrom(address from, address to, uint256 amount) returns (bool)',
    // ERC20Permit (EIP-2612)
    'function nonces(address owner) view returns (uint256)',
    'function DOMAIN_SEPARATOR() view returns (bytes32)',
    'function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)',
    // OAppCore / OFTCore
    'function owner() view returns (address)',
    'function endpoint() view returns (address)',
    'function sharedDecimals() view returns (uint8)',
    'function approvalRequired() view returns (bool)',
    'function oftVersion() view returns (bytes4 interfaceId, uint64 version)',
    'function peers(uint32 eid) view returns (bytes32)',
    'function enforcedOptions(uint32 eid, uint16 msgType) view returns (bytes)',
]

// ── Helpers ────────────────────────────────────────────────────────────────

let _passed = 0
let _failed = 0
let _skipped = 0

function pass(label: string, detail?: string) {
    _passed++
    console.log(`  \u2713  ${label}${detail ? '  — ' + detail : ''}`)
}
function fail(label: string, detail: string) {
    _failed++
    console.log(`  \u2717  ${label}  — ${detail}`)
}
function skip(label: string, reason: string) {
    _skipped++
    console.log(`  \u2212  ${label}  — ${reason}`)
}
function section(title: string) {
    console.log(`\n  ${'─'.repeat(56)}`)
    console.log(`  ${title}`)
    console.log(`  ${'─'.repeat(56)}`)
}

function getDeployedAddress(network: string, contractFile: string): string | null {
    const filePath = path.join(__dirname, '..', 'deployments', network, `${contractFile}.json`)
    if (!fs.existsSync(filePath)) return null
    return JSON.parse(fs.readFileSync(filePath, 'utf8')).address
}

function formatPeer(raw: string): string {
    if (raw === ethers.constants.HashZero) return '(not set)'
    try { return ethers.utils.getAddress('0x' + raw.slice(-40)) } catch { return raw }
}

function decodeEnforcedOptions(raw: string): string {
    if (!raw || raw === '0x') return '(not set)'
    try {
        const bytes = ethers.utils.arrayify(raw)
        if (bytes.length < 2 || bytes[0] !== 0x00 || bytes[1] !== 0x03) return `(unknown: ${raw})`
        const parts: string[] = []
        let offset = 2
        while (offset < bytes.length) {
            offset += 1  // skip workerId
            if (offset + 2 > bytes.length) break
            const optionLen = (bytes[offset] << 8) | bytes[offset + 1]
            offset += 2
            if (offset + optionLen > bytes.length) break
            const optionType = bytes[offset]
            const data = bytes.slice(offset + 1, offset + optionLen)
            offset += optionLen
            if (optionType === 1) {
                const gas   = ethers.BigNumber.from(data.slice(0, 16))
                const value = data.length >= 32 ? ethers.BigNumber.from(data.slice(16, 32)) : ethers.BigNumber.from(0)
                parts.push(`LZ_RECEIVE  gas=${gas}${value.isZero() ? '' : `  value=${value}`}`)
            } else {
                parts.push(`TYPE_${optionType}  data=${ethers.utils.hexlify(data)}`)
            }
        }
        return parts.length > 0 ? parts.join(' | ') : '(empty)'
    } catch { return `(decode error)` }
}

function parseArgs(): { network?: string; sendAllTo?: string } {
    const args = process.argv.slice(2)
    let network: string | undefined
    let sendAllTo: string | undefined
    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--network')     network   = args[++i]
        if (args[i] === '--send-all-to') sendAllTo = args[++i]
    }
    return { network, sendAllTo }
}

// ── EIP-2612 permit signature ─────────────────────────────────────────────

async function signPermit(
    signer: ethers.Wallet,
    tokenAddress: string,
    spender: string,
    value: ethers.BigNumber,
    nonce: ethers.BigNumber,
    deadline: ethers.BigNumber,
    domainSeparator: string,
    chainId: number,
    tokenName: string,
): Promise<{ v: number; r: string; s: string }> {
    // EIP-712 typed data for EIP-2612 permit
    const domain = {
        name: tokenName,
        version: '1',
        chainId,
        verifyingContract: tokenAddress,
    }
    const types = {
        Permit: [
            { name: 'owner',    type: 'address' },
            { name: 'spender',  type: 'address' },
            { name: 'value',    type: 'uint256' },
            { name: 'nonce',    type: 'uint256' },
            { name: 'deadline', type: 'uint256' },
        ],
    }
    const values = {
        owner:    signer.address,
        spender,
        value,
        nonce,
        deadline,
    }
    const sig = await signer._signTypedData(domain, types, values)
    return ethers.utils.splitSignature(sig)
}

// ── Main smoke test ────────────────────────────────────────────────────────

async function runSmokeTest(
    network: string,
    cfg: typeof CHAINS['base'],
    signer: ethers.Wallet,
    sendAllTo?: string,
) {
    const contractAddr = getDeployedAddress(network, cfg.contractFile)
    if (!contractAddr) throw new Error(`No deployment for ${cfg.contractFile} on ${network}`)

    const provider  = signer.provider as ethers.providers.JsonRpcProvider
    const oft       = new ethers.Contract(contractAddr, OFT_ABI, signer)
    const chainId   = (await provider.getNetwork()).chainId

    console.log(`\n  Contract : ${contractAddr}`)
    console.log(`  Signer   : ${signer.address}`)
    console.log(`  Chain ID : ${chainId}`)

    // ── READ checks ─────────────────────────────────────────────────────────
    section('READ — token metadata')

    const [name, symbol, decimals, sharedDecimals, totalSupply, balance, nativeBalance, approvalRequired] =
        await Promise.all([
            oft.name(),
            oft.symbol(),
            oft.decimals(),
            oft.sharedDecimals(),
            oft.totalSupply(),
            oft.balanceOf(signer.address),
            provider.getBalance(signer.address),
            oft.approvalRequired(),
        ])

    pass('name()',               name)
    pass('symbol()',             symbol)
    pass('decimals()',           String(decimals))
    pass('sharedDecimals()',     String(sharedDecimals))
    pass('totalSupply()',        `${ethers.utils.formatUnits(totalSupply, decimals)} ${symbol}`)
    pass('balanceOf(signer)',    `${ethers.utils.formatUnits(balance, decimals)} ${symbol}`)
    pass('nativeBalance(signer)',`${ethers.utils.formatEther(nativeBalance)} (native)`)
    pass('approvalRequired()',   String(approvalRequired))

    section('READ — OApp config')

    const [owner, endpointAddr] = await Promise.all([
        oft.owner(),
        oft.endpoint(),
    ])
    const { interfaceId, version } = await oft.oftVersion()
    const [nonce, domainSeparator] = await Promise.all([
        oft.nonces(signer.address),
        oft.DOMAIN_SEPARATOR(),
    ])

    pass('owner()',           owner)
    pass('endpoint()',        endpointAddr)
    pass('oftVersion()',      `interfaceId=${interfaceId}  version=${version}`)
    pass('nonces(signer)',    nonce.toString())
    pass('DOMAIN_SEPARATOR()',domainSeparator.slice(0, 18) + '...')

    section('READ — peers & enforced options')

    for (const peerEid of cfg.peerEids) {
        const peer = await oft.peers(peerEid)
        const label = (EID_LABEL[peerEid] ?? `eid-${peerEid}`).padEnd(20)
        pass(`peers(${peerEid})  ${label}`, formatPeer(peer))
    }

    for (const peerEid of cfg.peerEids) {
        for (const msgType of [1, 2]) {
            const opts = await oft.enforcedOptions(peerEid, msgType)
            const label = EID_LABEL[peerEid] ?? `eid-${peerEid}`
            if (opts && opts !== '0x') {
                pass(`enforcedOptions(${peerEid}, ${msgType})  ${label}`, decodeEnforcedOptions(opts))
            } else {
                skip(`enforcedOptions(${peerEid}, ${msgType})  ${label}`, 'not set')
            }
        }
    }

    // ── WRITE checks ─────────────────────────────────────────────────────────

    section('WRITE — transfer, approve, transferFrom, permit')

    const unit = ethers.BigNumber.from(10).pow(decimals)

    if (balance.isZero()) {
        skip('write tests', 'signer token balance is 0 — bridge some tokens first')
        return
    }

    // >= 1 token → use 1 token; < 1 token → use 10% of balance
    const testAmount = balance.gte(unit) ? unit : balance.div(10).isZero() ? balance : balance.div(10)
    const testLabel  = balance.gte(unit) ? '1 token' : `10% of balance (< 1 token)`
    console.log(`\n  testAmount : ${ethers.utils.formatUnits(testAmount, decimals)} ${symbol}  (${testLabel})`)

    // Unwrap ethers v5 errors to the actual revert/RPC reason
    function errMsg(err: any): string {
        if (err?.code === 'SERVER_ERROR' || err?.reason === 'processing response error') {
            const rpc = err?.error
            return rpc?.data?.message ?? rpc?.message ?? JSON.stringify(rpc) ?? err.reason
        }
        if (err?.code === 'CALL_EXCEPTION') {
            return err?.errorName ?? err?.reason ?? `revert (data=${String(err?.data).slice(0, 10)}...)`
        }
        return err?.reason ?? err?.error?.reason ?? err?.message?.split('\n')[0] ?? String(err)
    }

    // Build gas overrides — handle both EIP-1559 networks and legacy gas-price networks.
    // Some networks may return null for maxFeePerGas and fall back to a plain gasPrice.
    // gasLimit is set explicitly so estimation is never attempted — avoids "cannot estimate gas"
    // on networks that return unhelpful errors from eth_estimateGas.
    const MIN_TIP   = ethers.utils.parseUnits('30', 'gwei')
    const GAS_LIMIT = 120_000
    const feeData   = await provider.getFeeData()
    let gasOverrides: Record<string, any>
    if (feeData.maxFeePerGas != null && feeData.maxPriorityFeePerGas != null) {
        const tip = feeData.maxPriorityFeePerGas.lt(MIN_TIP) ? MIN_TIP : feeData.maxPriorityFeePerGas
        const fee = feeData.maxFeePerGas.lt(MIN_TIP) ? MIN_TIP.mul(2) : feeData.maxFeePerGas
        gasOverrides = { maxPriorityFeePerGas: tip, maxFeePerGas: fee, gasLimit: GAS_LIMIT }
    } else {
        // Legacy network — use gasPrice, bump to MIN_TIP if below
        const gasPrice = feeData.gasPrice ?? MIN_TIP
        gasOverrides = { gasPrice: gasPrice.lt(MIN_TIP) ? MIN_TIP : gasPrice, gasLimit: GAS_LIMIT }
    }

    // callStatic first to get a clean revert reason before sending a real tx
    async function staticCheck(method: string, args: any[]): Promise<boolean> {
        try {
            await (oft.callStatic as any)[method](...args)
            return true
        } catch (err: any) {
            fail(`${method} (static check)`, errMsg(err))
            return false
        }
    }

    // 1. transfer (to self)
    if (await staticCheck('transfer', [signer.address, testAmount])) {
        try {
            const tx = await oft.transfer(signer.address, testAmount, gasOverrides)
            const receipt = await tx.wait()
            pass('transfer(self, testAmount)', `tx ${receipt.transactionHash}  gas ${receipt.gasUsed}`)
        } catch (err: any) {
            fail('transfer(self, testAmount)', errMsg(err))
        }
    }

    // 2. approve
    const spender = signer.address  // approve self for simplicity
    let approveOk = false
    if (await staticCheck('approve', [spender, testAmount])) {
        try {
            const tx = await oft.approve(spender, testAmount, gasOverrides)
            const receipt = await tx.wait()
            const allowance = await oft.allowance(signer.address, spender)
            pass('approve(self, testAmount)', `tx ${receipt.transactionHash}  allowance now ${ethers.utils.formatUnits(allowance, decimals)}`)
            approveOk = true
        } catch (err: any) {
            fail('approve(self, testAmount)', errMsg(err))
        }
    }

    // 3. transferFrom — only attempt if approve confirmed (allowance is set)
    if (!approveOk) {
        skip('transferFrom(self, self, testAmount)', 'skipped — approve did not confirm')
    } else {
        try {
            const tx = await oft.transferFrom(signer.address, signer.address, testAmount, gasOverrides)
            const receipt = await tx.wait()
            pass('transferFrom(self, self, testAmount)', `tx ${receipt.transactionHash}  gas ${receipt.gasUsed}`)
        } catch (err: any) {
            fail('transferFrom(self, self, testAmount)', errMsg(err))
        }
    }

    // 4. permit (EIP-2612) — sign approval off-chain, static-check, then submit on-chain
    try {
        const permitNonce = await oft.nonces(signer.address)
        const deadline    = ethers.BigNumber.from(Math.floor(Date.now() / 1000) + 3600)

        const sig = await signPermit(
            signer,
            contractAddr,
            spender,
            testAmount,
            permitNonce,
            deadline,
            domainSeparator,
            chainId,
            name,
        )

        // Static check to catch invalid signature / domain mismatch before sending
        try {
            await oft.callStatic.permit(signer.address, spender, testAmount, deadline, sig.v, sig.r, sig.s)
        } catch (err: any) {
            fail('permit(EIP-2612, testAmount)', `static check: ${errMsg(err)}`)
            return
        }

        const tx = await oft.permit(signer.address, spender, testAmount, deadline, sig.v, sig.r, sig.s, gasOverrides)
        const receipt = await tx.wait()
        const allowanceAfter = await oft.allowance(signer.address, spender)
        pass(
            'permit(EIP-2612, testAmount)',
            `tx ${receipt.transactionHash}  allowance now ${ethers.utils.formatUnits(allowanceAfter, decimals)}`
        )
    } catch (err: any) {
        fail('permit(EIP-2612, testAmount)', errMsg(err))
    }

    // 5. Optional: send all to another address
    if (sendAllTo) {
        section('OPTIONAL — send all tokens to ' + sendAllTo)
        try {
            const currentBalance = await oft.balanceOf(signer.address)
            if (currentBalance.isZero()) {
                skip('send-all-to', 'balance is 0')
            } else {
                const tx = await oft.transfer(sendAllTo, currentBalance, gasOverrides)
                const receipt = await tx.wait()
                pass(
                    `transfer(${sendAllTo}, all)`,
                    `${ethers.utils.formatUnits(currentBalance, decimals)} ${symbol}  tx ${receipt.transactionHash}`
                )
            }
        } catch (err: any) {
            fail('send-all-to', err?.reason ?? err?.message ?? String(err))
        }
    }
}

// ── Entry point ────────────────────────────────────────────────────────────

async function main() {
    const { network, sendAllTo } = parseArgs()

    if (!network) {
        console.error('Usage: npx ts-node scripts/oftSmokeTest.ts --network <base|polygon>')
        process.exit(1)
    }

    const cfg = CHAINS[network]
    if (!cfg) {
        console.error(`Unknown network: ${network}. Valid options: ${Object.keys(CHAINS).join(', ')}`)
        process.exit(1)
    }

    const rpcUrl = process.env[cfg.rpcVar]
    if (!rpcUrl) throw new Error(`${cfg.rpcVar} not set in .env`)

    const privateKeyA = process.env.PRIVATE_KEY_A
    if (!privateKeyA) throw new Error('PRIVATE_KEY_A not set in .env')

    const provider = new ethers.providers.JsonRpcProvider(rpcUrl)
    const signer   = new ethers.Wallet(privateKeyA, provider)

    console.log(`\n${'═'.repeat(62)}`)
    console.log(`  OFT Smoke Test — ${network}`)
    console.log('═'.repeat(62))

    await runSmokeTest(network, cfg, signer, sendAllTo)

    console.log(`\n${'═'.repeat(62)}`)
    console.log(`  Result: ${_passed} passed  ${_failed} failed  ${_skipped} skipped`)
    console.log('═'.repeat(62) + '\n')

    if (_failed > 0) process.exit(1)
}

main().catch((err) => {
    console.error(err)
    process.exit(1)
})
