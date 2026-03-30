// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.22;

import { OpenOFTAdapter } from "../OpenOFTAdapter.sol";

// @dev WARNING: This is for testing purposes only
contract MyNativeOFTAdapterMock is OpenOFTAdapter {
    constructor(
        uint8 _localDecimals,
        address _lzEndpoint,
        address _delegate
    ) OpenOFTAdapter(_localDecimals, _lzEndpoint, _delegate) {}

    function removeDust(uint256 _amountLD) public view returns (uint256 amountLD) {
        return _removeDust(_amountLD);
    }
}
