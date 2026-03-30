// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.20;

import { OFTTest } from "@layerzerolabs/oft-evm-upgradeable/test/OFT.t.sol";
import { MyOFTUpgradeableMock } from "../../contracts/mocks/MyOFTUpgradeableMock.sol";
import { OmnichainOpen } from "../../contracts/OmnichainOpen.sol";
import { MyNativeOFTAdapterMock } from "../mocks/NativeOFTAdapterMock.sol";
import { OptionsBuilder } from "@layerzerolabs/oapp-evm/contracts/oapp/libs/OptionsBuilder.sol";
import { SendParam } from "@layerzerolabs/oft-evm/contracts/interfaces/IOFT.sol";
import { MessagingFee } from "@layerzerolabs/oft-evm/contracts/OFTCore.sol";

contract MyOFTFuzzTest is OFTTest {
    using OptionsBuilder for bytes;

    MyNativeOFTAdapterMock private adapterA;
    MyOFTUpgradeableMock private upgradeableB;

    function setUp() public override {
        super.setUp(); // sets up 3 endpoints, deals userA/B/C 1000 ether each

        adapterA = MyNativeOFTAdapterMock(
            _deployOApp(
                type(MyNativeOFTAdapterMock).creationCode,
                abi.encode(18, address(endpoints[aEid]), address(this))
            )
        );

        upgradeableB = MyOFTUpgradeableMock(
            _deployContractAndProxy(
                type(MyOFTUpgradeableMock).creationCode,
                abi.encode(address(endpoints[bEid])),
                abi.encodeWithSelector(
                    OmnichainOpen.initialize.selector,
                    "Token",
                    "TKN",
                    address(this)
                )
            )
        );

        address[] memory ofts = new address[](2);
        ofts[0] = address(adapterA);
        ofts[1] = address(upgradeableB);
        this.wireOApps(ofts);
    }

    // ─── Adapter fuzz ────────────────────────────────────────────────────────

    /// @dev native (adapter A) → upgradeable OFT (B)
    function testFuzz_adapter_send_to_upgradeable_oft(uint256 amountToSend) public {
        amountToSend = bound(amountToSend, 1e9, 100 ether);

        uint256 dustFreeAmount = adapterA.removeDust(amountToSend);
        bytes memory options = OptionsBuilder.newOptions().addExecutorLzReceiveOption(200000, 0);
        SendParam memory sendParam = SendParam(
            bEid,
            addressToBytes32(userB),
            amountToSend,
            dustFreeAmount,
            options,
            "",
            ""
        );
        MessagingFee memory fee = adapterA.quoteSend(sendParam, false);
        uint256 msgValue = fee.nativeFee + dustFreeAmount;

        uint256 userABalBefore = userA.balance;

        vm.prank(userA);
        adapterA.send{ value: msgValue }(sendParam, fee, payable(address(this)));
        verifyPackets(bEid, addressToBytes32(address(upgradeableB)));

        assertEq(userA.balance, userABalBefore - msgValue);
        assertEq(address(adapterA).balance, dustFreeAmount);
        assertEq(upgradeableB.balanceOf(userB), dustFreeAmount);
    }

    // ─── OFT fuzz ────────────────────────────────────────────────────────────

    /// @dev upgradeable OFT (B) → native back via adapter (A)
    function testFuzz_upgradeable_oft_send_back_to_adapter(uint256 amountToSend) public {
        amountToSend = bound(amountToSend, 1e9, 100 ether);
        uint256 dustFreeAmount = adapterA.removeDust(amountToSend);

        // seed adapter with native liquidity and mint equivalent tokens on OFT side
        vm.deal(address(adapterA), dustFreeAmount);
        upgradeableB.mint(userB, dustFreeAmount);

        bytes memory options = OptionsBuilder.newOptions().addExecutorLzReceiveOption(200000, 0);
        SendParam memory sendParam = SendParam(
            aEid,
            addressToBytes32(userA),
            dustFreeAmount,
            dustFreeAmount,
            options,
            "",
            ""
        );
        MessagingFee memory fee = upgradeableB.quoteSend(sendParam, false);

        uint256 userANativeBefore = userA.balance;
        uint256 adapterNativeBefore = address(adapterA).balance;

        vm.prank(userB);
        upgradeableB.send{ value: fee.nativeFee }(sendParam, fee, payable(address(this)));
        verifyPackets(aEid, addressToBytes32(address(adapterA)));

        assertEq(upgradeableB.balanceOf(userB), 0);
        assertEq(address(adapterA).balance, adapterNativeBefore - dustFreeAmount);
        assertEq(userA.balance, userANativeBefore + dustFreeAmount);
    }

    // ─── Round-trip fuzz ─────────────────────────────────────────────────────

    /// @dev adapter → OFT → adapter (full round-trip, adapter ends at zero)
    function testFuzz_round_trip(uint256 amountToSend) public {
        amountToSend = bound(amountToSend, 1e9, 100 ether);
        uint256 dustFreeAmount = adapterA.removeDust(amountToSend);

        bytes memory options = OptionsBuilder.newOptions().addExecutorLzReceiveOption(200000, 0);

        // Step 1: A → B
        SendParam memory sendAtoB = SendParam(
            bEid,
            addressToBytes32(userB),
            amountToSend,
            dustFreeAmount,
            options,
            "",
            ""
        );
        MessagingFee memory feeAtoB = adapterA.quoteSend(sendAtoB, false);

        vm.prank(userA);
        adapterA.send{ value: feeAtoB.nativeFee + dustFreeAmount }(sendAtoB, feeAtoB, payable(address(this)));
        verifyPackets(bEid, addressToBytes32(address(upgradeableB)));

        assertEq(upgradeableB.balanceOf(userB), dustFreeAmount);
        assertEq(address(adapterA).balance, dustFreeAmount);

        // Step 2: B → A (redeem native back to userA)
        SendParam memory sendBtoA = SendParam(
            aEid,
            addressToBytes32(userA),
            dustFreeAmount,
            dustFreeAmount,
            options,
            "",
            ""
        );
        MessagingFee memory feeBtoA = upgradeableB.quoteSend(sendBtoA, false);

        uint256 userANativeBefore = userA.balance;

        vm.prank(userB);
        upgradeableB.send{ value: feeBtoA.nativeFee }(sendBtoA, feeBtoA, payable(address(this)));
        verifyPackets(aEid, addressToBytes32(address(adapterA)));

        assertEq(upgradeableB.balanceOf(userB), 0);
        assertEq(address(adapterA).balance, 0);
        assertEq(userA.balance, userANativeBefore + dustFreeAmount);
    }
}
