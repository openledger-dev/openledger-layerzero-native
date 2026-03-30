// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.22;

import { Script, console } from "forge-std/Script.sol";
import { Origin } from "@layerzerolabs/lz-evm-protocol-v2/contracts/interfaces/ILayerZeroEndpointV2.sol";
import { ILayerZeroReceiver } from "@layerzerolabs/lz-evm-protocol-v2/contracts/interfaces/ILayerZeroReceiver.sol";
import { OFTMsgCodec } from "@layerzerolabs/oft-evm/contracts/libs/OFTMsgCodec.sol";
import { IOAppComposer } from "@layerzerolabs/oapp-evm/contracts/oapp/interfaces/IOAppComposer.sol";

/**
 * @title GasProfilerScript
 * @notice Profiles lzReceive and lzCompose gas usage across N runs.
 *
 * Usage (via package.json scripts):
 *
 *   pnpm gas:lzReceive \
 *     <rpcUrl> \
 *     <endpointAddress> \
 *     <srcEid> \
 *     <sender> \
 *     <dstEid> \
 *     <receiver> \
 *     <message> \
 *     <msgValue> \
 *     <numOfRuns>
 *
 *   pnpm gas:lzCompose \
 *     <rpcUrl> \
 *     <endpointAddress> \
 *     <srcEid> \
 *     <sender> \
 *     <dstEid> \
 *     <receiver> \
 *     <composer> \
 *     <composeMsg> \
 *     <msgValue> \
 *     <numOfRuns>
 */
contract GasProfilerScript is Script {

    // ── lzReceive profiler ─────────────────────────────────────────────────────

    function run_lzReceive(
        string  calldata rpcUrl,
        address          endpointAddress,
        uint32           srcEid,
        address          sender,
        uint32           dstEid,
        address          receiver,
        bytes   calldata message,
        uint256          msgValue,
        uint256          numOfRuns
    ) external {
        vm.createSelectFork(rpcUrl);

        Origin memory origin = Origin({
            srcEid:   srcEid,
            sender:   bytes32(uint256(uint160(sender))),
            nonce:    1
        });

        bytes32 guid    = keccak256(abi.encodePacked(srcEid, sender, dstEid, receiver, block.timestamp));
        address executor = address(0);
        bytes memory extraData = "";

        // Fund the receiver with ETH so NativeOFTAdapter can unlock native tokens.
        // This is a no-op for regular OFT contracts (mint-based) but required for
        // NativeOFTAdapter destinations where lzReceive sends native ETH to the recipient.
        vm.deal(receiver, 10 ether);

        uint256 totalGas = 0;
        uint256 minGas   = type(uint256).max;
        uint256 maxGas   = 0;
        uint256 runs     = 0;

        for (uint256 i = 0; i < numOfRuns; i++) {
            // Unique nonce per run to avoid "already delivered" revert
            origin.nonce = uint64(i + 1);
            bytes32 runGuid = keccak256(abi.encodePacked(guid, i));

            // Prank as the endpoint so the OFT's msg.sender == endpoint guard passes,
            // bypassing DVN packet verification which would reject forged GUIDs.
            uint256 gasBefore = gasleft();
            vm.prank(endpointAddress);
            try ILayerZeroReceiver(receiver).lzReceive{ value: msgValue }(origin, runGuid, message, executor, extraData) {
                uint256 gasUsed = gasBefore - gasleft();
                totalGas += gasUsed;
                if (gasUsed < minGas) minGas = gasUsed;
                if (gasUsed > maxGas) maxGas = gasUsed;
                runs++;
            } catch {
                console.log("Run %d: lzReceive reverted - skipping", i);
            }
        }

        _printResults("lzReceive", runs, totalGas, minGas, maxGas);
    }

    // ── lzCompose profiler ─────────────────────────────────────────────────────

    function run_lzCompose(
        string  calldata rpcUrl,
        address          endpointAddress,
        uint32           srcEid,
        address          sender,
        uint32           dstEid,
        address          receiver,
        address          composer,
        bytes   calldata composeMsg,
        uint256          msgValue,
        uint256          numOfRuns
    ) external {
        vm.createSelectFork(rpcUrl);

        bytes32 guid     = keccak256(abi.encodePacked(srcEid, sender, dstEid, receiver, block.timestamp));
        address executor = address(0);
        bytes memory extraData = "";

        uint256 totalGas = 0;
        uint256 minGas   = type(uint256).max;
        uint256 maxGas   = 0;
        uint256 runs     = 0;

        for (uint256 i = 0; i < numOfRuns; i++) {
            bytes32 runGuid = keccak256(abi.encodePacked(guid, i));

            uint256 gasBefore = gasleft();
            try IOAppComposer(composer).lzCompose{ value: msgValue }(
                sender,
                runGuid,
                composeMsg,
                executor,
                extraData
            ) {
                uint256 gasUsed = gasBefore - gasleft();
                totalGas += gasUsed;
                if (gasUsed < minGas) minGas = gasUsed;
                if (gasUsed > maxGas) maxGas = gasUsed;
                runs++;
            } catch {
                console.log("Run %d: lzCompose reverted - skipping", i);
            }
        }

        _printResults("lzCompose", runs, totalGas, minGas, maxGas);
    }

    // ── Internal ───────────────────────────────────────────────────────────────

    function _printResults(
        string memory fn,
        uint256 runs,
        uint256 totalGas,
        uint256 minGas,
        uint256 maxGas
    ) internal pure {
        if (runs == 0) {
            console.log("[%s] All runs reverted - no gas data", fn);
            return;
        }
        uint256 avgGas = totalGas / runs;
        console.log("=== %s Gas Profile ===", fn);
        console.log("  Runs    : %d", runs);
        console.log("  Avg     : %d", avgGas);
        console.log("  Min     : %d", minGas);
        console.log("  Max     : %d", maxGas);
        console.log("");
        console.log("  Recommended enforced gas (avg + 20%% buffer): %d", avgGas * 120 / 100);
    }
}
