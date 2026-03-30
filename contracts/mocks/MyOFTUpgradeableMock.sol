// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.22;

import { OmnichainOpen } from "../OmnichainOpen.sol";

// @dev WARNING: This is for testing purposes only
/// @custom:oz-upgrades-unsafe-allow missing-initializer missing-initializer-call
contract MyOFTUpgradeableMock is OmnichainOpen {
    constructor(address _lzEndpoint) OmnichainOpen(_lzEndpoint) {}

    function mint(address _to, uint256 _amount) public {
        _mint(_to, _amount);
    }
}
