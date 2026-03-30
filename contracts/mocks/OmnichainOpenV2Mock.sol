// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.34;

import { OFTUpgradeable } from "@layerzerolabs/oft-evm-upgradeable/contracts/oft/OFTUpgradeable.sol";
import { ERC20PermitUpgradeable } from "@openzeppelin/contracts-upgradeable/token/ERC20/extensions/ERC20PermitUpgradeable.sol";
import { EIP3009 } from "./EIP3009.sol";
import { SendParam } from "@layerzerolabs/oft-evm/contracts/interfaces/IOFT.sol";

// @dev WARNING: This is for testing purposes only
contract OmnichainOpenV2Mock is OFTUpgradeable, ERC20PermitUpgradeable, EIP3009 {
    constructor(address _lzEndpoint) OFTUpgradeable(_lzEndpoint) {
        _disableInitializers();
    }

/// @dev This method is called specifically when deploying a new OFT
    function initialize(string memory _name, string memory _symbol, address _delegate) public initializer {
        __OFT_init(_name, _symbol, _delegate);
        __Ownable_init(_delegate);
        __ERC20Permit_init(_name); // internally calls __EIP712_init(_name, "1")
    }

    // /// @dev This method is called specifically when upgrading an existing OFT
    // ///https://docs.openzeppelin.com/contracts/5.x/api/proxy#initializable
    // /// @custom:oz-upgrades-validate-as-initializer
    // function initializeV2() public reinitializer(2) {
    //     __EIP712_init_unchained(name(), version())
    // }

}
