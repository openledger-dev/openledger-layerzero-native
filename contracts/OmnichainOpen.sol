// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.34;

import { OFTUpgradeable } from "@layerzerolabs/oft-evm-upgradeable/contracts/oft/OFTUpgradeable.sol";
import {ERC20PermitUpgradeable} from "@openzeppelin/contracts-upgradeable/token/ERC20/extensions/ERC20PermitUpgradeable.sol";

/**
 * @title  OmnichainOpen
 * @notice Upgradeable omnichain ERC20 token (OPEN) deployed across chains.
 * @dev    This contract is deployed as a TransparentUpgradeableProxy.
 *         all state is managed through the proxy.
 * @dev    Scope: OpenLedger ↔ other chains mesh only. Ethereum and BNB Chain are
 *         intentionally excluded — the OPEN token already exists on those networks under
 *         a separate legacy deployment and must not be peered with this mesh.
 *
 * @custom:security-contact security@openledger.xyz
 */
/// @custom:oz-upgrades-unsafe-allow missing-initializer-call
contract OmnichainOpen is OFTUpgradeable, ERC20PermitUpgradeable {

    /**
     * @dev Locks the implementation contract against direct initialization.
     *      All state is managed through the proxy.
     * @param _lzEndpoint LayerZero EndpointV2 address on the deployed chain
     */
    constructor(address _lzEndpoint) OFTUpgradeable(_lzEndpoint) {
        _disableInitializers();
    }

    /**
     * @notice Initializes the proxy. Called once by the deployer immediately after proxy deployment.
     * @param _name     Token name ("OPEN")
     * @param _symbol   Token symbol ("OPEN")
     * @param _delegate Address granted OFT delegate role and contract ownership
     */
    function initialize(string memory _name, string memory _symbol, address _delegate) public initializer {
        __OFT_init(_name, _symbol, _delegate);
        __Ownable_init(_delegate);
        __ERC20Permit_init(_name);
    }
}
