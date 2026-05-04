import { EndpointId } from '@layerzerolabs/lz-definitions'
import { ExecutorOptionType } from '@layerzerolabs/lz-v2-utilities'
import { TwoWayConfig, generateConnectionsConfig } from '@layerzerolabs/metadata-tools'
import { OAppEnforcedOption } from '@layerzerolabs/toolbox-hardhat'

import type { OmniPointHardhat } from '@layerzerolabs/toolbox-hardhat'


/**
 *  WARNING: ONLY 1 NativeOFTAdapter should exist for a given global mesh.
 *  Additionally, Ethereum and Binance Chain must be configured separately,
 *  as tokens already exist on those networks and they operate as independent meshes.
 */

// ── Owner / delegate (multisig)
// const ownerAddr    = '<multisig-address>'
// const delegateAddr = '<multisig-address>'

const OPENLEDGER_CONFIRMATIONS = 20 // 10 + 10
const BASE_CONFIRMATIONS = 20 // 10 + 10
const POLYGON_CONFIRMATIONS = 32 //  https://docs.polygon.technology/pos/concepts/finality/finality/

//Chain A contract
const openledgerContract: OmniPointHardhat = {
    eid: EndpointId.OPENLEDGER_V2_MAINNET,
    contractName: 'OpenOFTAdapter',
}

//Chain B contract
const baseContract: OmniPointHardhat = {
    eid: EndpointId.BASE_V2_MAINNET,
    contractName: 'OmnichainOpen',
}


//Chain C contract
const polygonContract: OmniPointHardhat = {
    eid: EndpointId.POLYGON_V2_MAINNET,
    contractName: 'OmnichainOpen',
}


// Pathways: Fully connected mesh
// - OpenLedger ↔ Base
// - OpenLedger ↔ Polygon
// - Base ↔ Polygon

// Gas limits extrapolated from mainnet profiling (2026-03-26, GasProfiler.s.sol, 20 runs, amountSD=1000).
// *** Re-profile on mainnet before launch and update these values. ***

// msgType: 2 (SEND_AND_CALL / lzCompose) is intentionally not configured.
// - lzCompose is not implemented in the current OApp contracts
//
// Note:
// If lzCompose is introduced in the future, enforced options will be
// explicitly defined and configured.

const ENFORCED_OPTS_TO_OPENLEDGER: OAppEnforcedOption[] = [
    { msgType: 1, optionType: ExecutorOptionType.LZ_RECEIVE, gas: 80000, value: 0 },
]

const ENFORCED_OPTS_TO_BASE: OAppEnforcedOption[] = [
    { msgType: 1, optionType: ExecutorOptionType.LZ_RECEIVE, gas: 80000, value: 0 },
]

const ENFORCED_OPTS_TO_POLYGON: OAppEnforcedOption[] = [
    { msgType: 1, optionType: ExecutorOptionType.LZ_RECEIVE, gas: 80000, value: 0 },
]

// With the config generator, pathways declared are automatically bidirectional.
// Enforced options format: [opts enforced on dst-B when A→B, opts enforced on dst-A when B→A]
//
// Each named constant defines the gas limit for ONE destination chain — the gas
// cost of lzReceive on that chain does not depend on which chain sent the message.
// That is why the same constant appears in two pathway entries:
//
//   ENFORCED_OPTS_TO_BASE       — covers OpenLedger→Base AND Polygon→Base
//     Both land on the same OmnichainOpen on Base.
//
//   ENFORCED_OPTS_TO_POLYGON    — covers OpenLedger→Polygon AND Base→Polygon
//     Both land on the same OmnichainOpen on Polygon.
//
//   ENFORCED_OPTS_TO_OPENLEDGER — covers Base→OpenLedger AND Polygon→OpenLedger
//     Both unlock ETH in the same NativeOFTAdapter on OpenLedger.
const pathways: TwoWayConfig[] = [
    [
        openledgerContract, // Chain A
        baseContract,       // Chain B
        [['LayerZero Labs'], [['Nethermind', 'Horizen'], 1]],
        [OPENLEDGER_CONFIRMATIONS, BASE_CONFIRMATIONS],
        [ENFORCED_OPTS_TO_BASE, ENFORCED_OPTS_TO_OPENLEDGER],
    ],
    [
        openledgerContract, // Chain A
        polygonContract,    // Chain C
        [['LayerZero Labs'], [['Nethermind', 'Horizen'], 1]],
        [OPENLEDGER_CONFIRMATIONS, POLYGON_CONFIRMATIONS],
        [ENFORCED_OPTS_TO_POLYGON, ENFORCED_OPTS_TO_OPENLEDGER],
    ],
    [
        baseContract,    // Chain B
        polygonContract, // Chain C
        [['LayerZero Labs'], [['Nethermind', 'Google'], 1]],
        [BASE_CONFIRMATIONS,POLYGON_CONFIRMATIONS],
        [ENFORCED_OPTS_TO_POLYGON, ENFORCED_OPTS_TO_BASE],
    ],
]

export default async function () {
    // Generate the connections config based on the pathways
    const connections = await generateConnectionsConfig(pathways)
    return {
        contracts: [{ contract: openledgerContract }, { contract: baseContract }, { contract: polygonContract }],
        connections,
    }
}
