// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.34;

import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { NativeOFTAdapter } from "@layerzerolabs/oft-evm/contracts/NativeOFTAdapter.sol";

/**
 * @title  OpenOFTAdapter
 * @notice NativeOFTAdapter deployed on OpenLedger — an OP Stack L2 where OPEN is the
 *         native gas token. Locks OPEN on outbound sends; releases it on inbound receives.
 * @dev    Wraps native OPEN for cross-chain transfers using LayerZero V2. When tokens are
 *         sent cross-chain, OPEN is locked in this contract. When tokens return, OPEN is
 *         unlocked and released to the recipient. The locked OPEN balance always equals
 *         the total OPEN supply circulating on all destination chains.
 *
 * @dev    WARNING: Only one NativeOFTAdapter should exist per global mesh. Deploying a
 *         second adapter breaks the invariant that locked OPEN = circulating supply.
 *
 * @dev    WARNING: Never redeploy over an existing adapter. It holds locked OPEN backing
 *         all circulating supply on destination chains — redeployment would strand funds.
 *
 * @dev    Scope: OpenLedger ↔ Other chains mesh only. Ethereum and BNB Chain are
 *         intentionally excluded — the OPEN token already exists on those networks under
 *         a separate legacy deployment and must not be peered with this adapter.
 *
 * @custom:security-contact security@openledger.xyz
 */
contract OpenOFTAdapter is NativeOFTAdapter {

    /**
     * @notice Deploys the adapter and sets the LayerZero endpoint and delegate.
     * @param _localDecimals Number of decimals for the native token (18 for OPEN)
     * @param _lzEndpoint    LayerZero EndpointV2 address on OpenLedger
     * @param _delegate      Address granted OFT delegate role and contract ownership
     */
    constructor(
        uint8 _localDecimals,
        address _lzEndpoint,
        address _delegate
    ) NativeOFTAdapter(_localDecimals, _lzEndpoint, _delegate) Ownable(_delegate) {}
}
