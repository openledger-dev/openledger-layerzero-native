// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.20;

import { OFTTest } from "@layerzerolabs/oft-evm-upgradeable/test/OFT.t.sol";
import { EndpointV2Mock } from "@layerzerolabs/test-devtools-evm-foundry/contracts/mocks/EndpointV2Mock.sol";
import { MyOFTUpgradeableMock } from "../../contracts/mocks/MyOFTUpgradeableMock.sol";
import { OmnichainOpen } from "../../contracts/OmnichainOpen.sol";
import { MyNativeOFTAdapterMock } from "../mocks/NativeOFTAdapterMock.sol";
import { Initializable } from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import { OptionsBuilder } from "@layerzerolabs/oapp-evm/contracts/oapp/libs/OptionsBuilder.sol";
import { SendParam, OFTReceipt } from "@layerzerolabs/oft-evm/contracts/interfaces/IOFT.sol";
import { MessagingFee, MessagingReceipt } from "@layerzerolabs/oft-evm/contracts/OFTCore.sol";

contract MyOFTUpgradeableTest is OFTTest {
    using OptionsBuilder for bytes;

    bytes32 internal constant IMPLEMENTATION_SLOT = 0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc;

    function test_oft_implementation_initialization_disabled() public {
        MyOFTUpgradeableMock oftUpgradeable = MyOFTUpgradeableMock(
            _deployContractAndProxy(
                type(MyOFTUpgradeableMock).creationCode,
                abi.encode(address(endpoints[aEid])),
                abi.encodeWithSelector(
                    OmnichainOpen.initialize.selector,
                    "oftUpgradeable",
                    "oftUpgradeable",
                    address(this)
                )
            )
        );

        bytes32 implementationRaw = vm.load(address(oftUpgradeable), IMPLEMENTATION_SLOT);
        address implementationAddress = address(uint160(uint256(implementationRaw)));

        MyOFTUpgradeableMock oftUpgradeableImplementation = MyOFTUpgradeableMock(implementationAddress);

        vm.expectRevert(Initializable.InvalidInitialization.selector);
        oftUpgradeableImplementation.initialize("oftUpgradeable", "oftUpgradeable", address(this));

        EndpointV2Mock endpoint = EndpointV2Mock(address(oftUpgradeable.endpoint()));
        assertEq(endpoint.delegates(address(oftUpgradeable)), address(this));
        assertEq(endpoint.delegates(implementationAddress), address(0));
    }

    function test_adapter_send_to_upgradeable_oft() public {
        MyNativeOFTAdapterMock adapterA = MyNativeOFTAdapterMock(
            _deployOApp(
                type(MyNativeOFTAdapterMock).creationCode,
                abi.encode(18, address(endpoints[aEid]), address(this))
            )
        );

        MyOFTUpgradeableMock upgradeableB = MyOFTUpgradeableMock(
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

        uint256 amountToSend = 1 ether;
        bytes memory options = OptionsBuilder.newOptions().addExecutorLzReceiveOption(200000, 0);
        SendParam memory sendParam = SendParam(
            bEid,
            addressToBytes32(userB),
            amountToSend,
            amountToSend,
            options,
            "",
            ""
        );
        MessagingFee memory fee = adapterA.quoteSend(sendParam, false);
        uint256 msgValue = fee.nativeFee + adapterA.removeDust(amountToSend);

        vm.prank(userA);
        adapterA.send{ value: msgValue }(sendParam, fee, payable(address(this)));
        verifyPackets(bEid, addressToBytes32(address(upgradeableB)));

        assertEq(userA.balance, 1000 ether - msgValue);
        assertEq(address(adapterA).balance, amountToSend);
        assertEq(upgradeableB.balanceOf(userB), amountToSend);
    }

    function testFuzz_adapter_send_to_upgradeable_oft(uint256 amountToSend) public {
        amountToSend = bound(amountToSend, 1e9, 100 ether);

        MyNativeOFTAdapterMock adapterA = MyNativeOFTAdapterMock(
            _deployOApp(
                type(MyNativeOFTAdapterMock).creationCode,
                abi.encode(18, address(endpoints[aEid]), address(this))
            )
        );

        MyOFTUpgradeableMock upgradeableB = MyOFTUpgradeableMock(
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

        vm.prank(userA);
        adapterA.send{ value: msgValue }(sendParam, fee, payable(address(this)));
        verifyPackets(bEid, addressToBytes32(address(upgradeableB)));

        assertEq(address(adapterA).balance, dustFreeAmount);
        assertEq(upgradeableB.balanceOf(userB), dustFreeAmount);
    }
}
