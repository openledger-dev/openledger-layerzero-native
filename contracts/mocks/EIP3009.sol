// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.34;


import {ERC20Upgradeable} from "@openzeppelin/contracts-upgradeable/token/ERC20/ERC20Upgradeable.sol";
import {EIP712Upgradeable} from "@openzeppelin/contracts-upgradeable/utils/cryptography/EIP712Upgradeable.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";


/**
 * @title  EIP-3009
 * @notice Upgradeable abstract implementation of EIP-3009: Transfer With Authorization.
 * @dev    Provides gasless ERC20 transfers via signed authorizations. Supports both EOA
 *         (v, r, s) and contract wallet (EIP-1271 bytes) signature formats. Inheriting
 *         contracts must expose these functions publicly.
 */
abstract contract EIP3009 is ERC20Upgradeable, EIP712Upgradeable {

    //==============================================================================
    // Type Declarations
    //==============================================================================

    struct EIP3009Storage {
        mapping(address authorizer => mapping(bytes32 nonce => bool used)) isAuthorizationUsed;
    }

    //==============================================================================
    // State Variables
    //==============================================================================

    bytes32 public constant TRANSFER_WITH_AUTHORIZATION_TYPEHASH =
        keccak256("TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)");

    bytes32 public constant RECEIVE_WITH_AUTHORIZATION_TYPEHASH =
        keccak256("ReceiveWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)");

    bytes32 public constant CANCEL_AUTHORIZATION_TYPEHASH =
        keccak256("CancelAuthorization(address authorizer,bytes32 nonce)");

    // keccak256(abi.encode(uint256(keccak256("EIP3009.storage")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 private constant EIP3009_STORAGE_LOCATION = 0xa9e3bcf9baa3fa1683563bd1746ac7f2164aea477289de172baa5d86e208b500;

    //==============================================================================
    // Events
    //==============================================================================

    /**
     * @notice Emitted when an authorization nonce is consumed by a transfer.
     * @param authorizer Address that signed the authorization
     * @param nonce      Nonce that was marked as used
     */
    event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce);

    /**
     * @notice Emitted when an authorization nonce is canceled by the authorizer.
     * @param authorizer Address that signed the cancellation
     * @param nonce      Nonce that was canceled
     */
    event AuthorizationCanceled(address indexed authorizer, bytes32 indexed nonce);

    //==============================================================================
    // Errors
    //==============================================================================

    /**
     * @notice Thrown when `to` does not match `msg.sender` in `receiveWithAuthorization`.
     * @param caller The actual caller
     * @param payee  The expected payee declared in the authorization
     */
    error InvalidPayee(address caller, address payee);

    /** @notice Thrown when `block.timestamp` is not yet past `validAfter`. */
    error InvalidAuthorization();

    /** @notice Thrown when `block.timestamp` has reached or passed `validBefore`. */
    error ExpiredAuthorization();

    /** @notice Thrown when the authorization nonce has already been used or canceled. */
    error UsedOrCanceledAuthorization();

    /** @notice Thrown when the recovered signer does not match `from`, or signer is the zero address. */
    error InvalidSignature();

    //==============================================================================
    // Functions
    //==============================================================================

    /**
     * @notice Execute a transfer with a signed authorization (v, r, s form).
     * @dev    Packs (r, s, v) into a bytes signature and delegates to the bytes overload.
     *         EOA signatures must be packed in the order r, s, v.
     * @param from        Payer's address (authorizer)
     * @param to          Payee's address
     * @param value       Amount to transfer
     * @param validAfter  Unix timestamp after which the authorization is valid
     * @param validBefore Unix timestamp before which the authorization is valid
     * @param nonce       Unique nonce chosen by the authorizer
     * @param v           ECDSA signature parameter v
     * @param r           ECDSA signature parameter r
     * @param s           ECDSA signature parameter s
     */
    function transferWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        transferWithAuthorization({
            from: from,
            to: to,
            value: value,
            validAfter: validAfter,
            validBefore: validBefore,
            nonce: nonce,
            signature: abi.encodePacked(r, s, v)
        });
    }

    /**
     * @notice Receive a transfer with a signed authorization (v, r, s form).
     * @dev    Caller must be the declared payee. Packs (r, s, v) and delegates to the bytes overload.
     *         EOA signatures must be packed in the order r, s, v.
     * @param from        Payer's address (authorizer)
     * @param to          Payee's address — must equal `msg.sender`
     * @param value       Amount to transfer
     * @param validAfter  Unix timestamp after which the authorization is valid
     * @param validBefore Unix timestamp before which the authorization is valid
     * @param nonce       Unique nonce chosen by the authorizer
     * @param v           ECDSA signature parameter v
     * @param r           ECDSA signature parameter r
     * @param s           ECDSA signature parameter s
     */
    function receiveWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        receiveWithAuthorization({
            from: from,
            to: to,
            value: value,
            validAfter: validAfter,
            validBefore: validBefore,
            nonce: nonce,
            signature: abi.encodePacked(r, s, v)
        });
    }

    /**
     * @notice Cancel an authorization nonce (v, r, s form).
     * @dev    Packs (r, s, v) and delegates to the bytes overload.
     * @param authorizer Address that originally signed the authorization
     * @param nonce      Nonce to cancel
     * @param v          ECDSA signature parameter v
     * @param r          ECDSA signature parameter r
     * @param s          ECDSA signature parameter s
     */
    function cancelAuthorization(address authorizer, bytes32 nonce, uint8 v, bytes32 r, bytes32 s) external {
        cancelAuthorization({ authorizer: authorizer, nonce: nonce, signature: abi.encodePacked(r, s, v) });
    }

    /**
     * @notice Returns whether an authorization nonce has been used or canceled.
     * @param authorizer Address of the authorizer
     * @param nonce      Nonce to query
     * @return True if the nonce is used or canceled
     */
    function authorizationState(address authorizer, bytes32 nonce) external view returns (bool) {
        return _getEIP3009Storage().isAuthorizationUsed[authorizer][nonce];
    }

    /**
     * @notice Execute a transfer with a signed authorization (bytes signature form).
     * @dev    Supports both EOA (packed r, s, v) and contract wallet (EIP-1271) signatures.
     * @param from        Payer's address (authorizer)
     * @param to          Payee's address
     * @param value       Amount to transfer
     * @param validAfter  Unix timestamp after which the authorization is valid
     * @param validBefore Unix timestamp before which the authorization is valid
     * @param nonce       Unique nonce chosen by the authorizer
     * @param signature   Signature bytes produced by an EOA or a contract wallet
     */
    function transferWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        bytes memory signature
    ) public {
        // Checks: authorization validity
        if (block.timestamp <= validAfter) revert InvalidAuthorization();
        if (block.timestamp >= validBefore) revert ExpiredAuthorization();
        _requireUnusedAuthorization({ authorizer: from, nonce: nonce });

        // Checks: valid signature
        _requireIsValidSignatureNow({
            signer: from,
            structHash: keccak256(
                abi.encode(TRANSFER_WITH_AUTHORIZATION_TYPEHASH, from, to, value, validAfter, validBefore, nonce)
            ),
            signature: signature
        });

        // Effects: mark authorization as used and transfer
        _markAuthorizationAsUsed({ authorizer: from, nonce: nonce });
        _transfer(from, to, value);
    }

    /**
     * @notice Receive a transfer with a signed authorization (bytes signature form).
     * @dev    Caller must be the declared payee — prevents front-running.
     *         Supports both EOA (packed r, s, v) and contract wallet (EIP-1271) signatures.
     * @param from        Payer's address (authorizer)
     * @param to          Payee's address — must equal `msg.sender`
     * @param value       Amount to transfer
     * @param validAfter  Unix timestamp after which the authorization is valid
     * @param validBefore Unix timestamp before which the authorization is valid
     * @param nonce       Unique nonce chosen by the authorizer
     * @param signature   Signature bytes produced by an EOA or a contract wallet
     */
    function receiveWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        bytes memory signature
    ) public {
        // Checks: authorization validity
        if (to != msg.sender) revert InvalidPayee({ caller: msg.sender, payee: to });
        if (block.timestamp <= validAfter) revert InvalidAuthorization();
        if (block.timestamp >= validBefore) revert ExpiredAuthorization();
        _requireUnusedAuthorization({ authorizer: from, nonce: nonce });

        // Checks: valid signature
        _requireIsValidSignatureNow({
            signer: from,
            structHash: keccak256(
                abi.encode(RECEIVE_WITH_AUTHORIZATION_TYPEHASH, from, to, value, validAfter, validBefore, nonce)
            ),
            signature: signature
        });

        // Effects: mark authorization as used and transfer
        _markAuthorizationAsUsed({ authorizer: from, nonce: nonce });
        _transfer(from, to, value);
    }

    /**
     * @notice Cancel an authorization nonce (bytes signature form).
     * @dev    Once canceled, the nonce cannot be used for any future authorization.
     * @param authorizer Address that originally signed the authorization
     * @param nonce      Nonce to cancel
     * @param signature  Signature bytes produced by an EOA or a contract wallet
     */
    function cancelAuthorization(address authorizer, bytes32 nonce, bytes memory signature) public {
        _requireUnusedAuthorization({ authorizer: authorizer, nonce: nonce });
        _requireIsValidSignatureNow({
            signer: authorizer,
            structHash: keccak256(abi.encode(CANCEL_AUTHORIZATION_TYPEHASH, authorizer, nonce)),
            signature: signature
        });

        _getEIP3009Storage().isAuthorizationUsed[authorizer][nonce] = true;
        emit AuthorizationCanceled({ authorizer: authorizer, nonce: nonce });
    }

    /**
     * @dev Validates an EIP-712 signature against a struct hash.
     *      Reverts if the signature is invalid or the signer is the zero address.
     * @param signer     Expected signer address
     * @param structHash EIP-712 struct hash of the authorization data
     * @param signature  Signature bytes to verify
     */
    function _requireIsValidSignatureNow(
        address signer,
        bytes32 structHash,
        bytes memory signature
    ) internal view {
        if (
            !SignatureChecker.isValidSignatureNow({
                signer: signer,
                hash: _hashTypedDataV4({structHash: structHash}),
                signature: signature
            }) || signer == address(0)
        ) revert InvalidSignature();
    }

    /**
     * @dev Returns the ERC-7201 namespaced storage struct for EIP-3009 state.
     */
    function _getEIP3009Storage() private pure returns (EIP3009Storage storage $) {
        assembly {
            $.slot := EIP3009_STORAGE_LOCATION
        }
    }

    /**
     * @dev Reverts if the authorization nonce has already been used or canceled.
     * @param authorizer Authorizer's address
     * @param nonce      Nonce to check
     */
    function _requireUnusedAuthorization(address authorizer, bytes32 nonce) private view {
        if (_getEIP3009Storage().isAuthorizationUsed[authorizer][nonce])
            revert UsedOrCanceledAuthorization();
    }

    /**
     * @dev Marks an authorization nonce as used and emits `AuthorizationUsed`.
     * @param authorizer Authorizer's address
     * @param nonce      Nonce to mark as used
     */
    function _markAuthorizationAsUsed(address authorizer, bytes32 nonce) private {
        _getEIP3009Storage().isAuthorizationUsed[authorizer][nonce] = true;
        emit AuthorizationUsed({ authorizer: authorizer, nonce: nonce });
    }
}
