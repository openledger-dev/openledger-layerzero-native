# LayerZero Native OFT — Setup & Deployment Guide

This project implements a cross-chain token using LayerZero V2. It combines a `NativeOFTAdapter` on OpenLedger (the native chain) with an upgradeable OFT proxy (`OmnichainOpen`) on Base and Polygon. This guide walks through environment setup, deployment, verification, wiring, and the upgrade flow.

---

## Requirements

| Tool | Version |
|------|---------|
| Node.js | `>= 18.16.0` |
| pnpm | recommended |
| forge | `>= 0.2.0` — required for Foundry tests and gas profiling |

---

## 1. Environment Setup

Two wallets are required for the deterministic deployment pattern:

- **Wallet A** (`PRIVATE_KEY_A`) — deploys the Proxy (nonce 0 → deterministic address), owns ProxyAdmin, is the OFT delegate, runs wiring
- **Wallet B** (`PRIVATE_KEY_B`) — deploys ProxyAdmin and Implementation

Create a `.env` file at the project root:

```bash
PRIVATE_KEY_A=0x...
PRIVATE_KEY_B=0x...

RPC_URL_OPENLEDGER=https://rpc.openledger.xyz
RPC_URL_BASE=https://base-mainnet.infura.io/v3/<KEY>
RPC_URL_POLYGON=https://polygon-mainnet.infura.io/v3/<KEY>
```

> If you only need a single-wallet setup (no deterministic address), use `MNEMONIC` instead of `PRIVATE_KEY_A` / `PRIVATE_KEY_B`.

---

## 2. Install & Compile

```bash
pnpm install

# Hardhat
pnpm compile:hardhat

# Foundry
forge build

# Both
pnpm compile:hardhat && forge build
```

---

## 3. Run Tests

```bash
# Hardhat tests
pnpm test:hardhat

# Foundry unit tests
forge test -vvv

# Foundry fuzz tests (2000 runs)
forge test --match-path test/foundry/Fuzz.t.sol --fuzz-runs 2000 -vvv
```

---

## 4. Deploy

**Before deploying to Base or Polygon:** Wallet B must have nonce 0 on each chain. The ProxyAdmin address is derived from Wallet B's nonce 0, which gives the proxy its deterministic address.

```bash
# Verify Wallet B nonce on each chain
cast nonce <WALLET_B_ADDRESS> --rpc-url $RPC_URL_BASE
cast nonce <WALLET_B_ADDRESS> --rpc-url $RPC_URL_POLYGON
```

```bash
# Step 1 — Deploy NativeOFTAdapter on OpenLedger (Wallet A)
pnpm hardhat deploy --network openledger --tags OpenOFTAdapter

# Step 2 — Deploy Upgradeable OFT on Base and Polygon (Wallet A + Wallet B)
pnpm hardhat deploy --network base --tags DeterministicAddr-OmnichainOpen
pnpm hardhat deploy --network polygon --tags DeterministicAddr-OmnichainOpen

# Step 3 — Wire all contracts (runs as Wallet A)
pnpm hardhat lz:oapp:wire --oapp-config layerzero.config.ts
```

> Use `hardhat deploy --network` directly — not `lz:deploy`. The `lz:deploy` command only supports a single deployer account and won't work with the two-wallet pattern.

---

## 5. Verify Contracts

```bash
export ETHERSCAN_API_KEY="<KEY>"

# OpenLedger
npx @layerzerolabs/verify-contract \
  -n openledger \
  -u https://scan.openledger.xyz:443/api\
  -k empty \
  --contracts OpenOFTAdapter

# Base
ls deployments/base
npx @layerzerolabs/verify-contract \
  -n base \
  -u https://api.etherscan.io/v2/api \
  -k $ETHERSCAN_API_KEY \
  --contracts OmnichainOpen

# OFT — Polygon
ls deployments/polygon
npx @layerzerolabs/verify-contract \
  -n polygon \
  -u https://api.etherscan.io/v2/api \
  -k $ETHERSCAN_API_KEY \
  --contracts OmnichainOpen
```

---

## 6. Inspect Wiring

After wiring, confirm peers and config are set correctly:

```bash
npx hardhat lz:oapp:peers:get --oapp-config layerzero.config.ts
npx hardhat lz:oapp-read:config:get --oapp-config layerzero.config.ts
```

---

## 7. Send Tokens (Cross-Chain Test)

### Endpoint IDs

| Network | EID |
|---------|-----|
| OpenLedger | `30392` |
| Base | `30184` |
| Polygon | `30109` |

```bash
export toAddress=0x...
export OL_EID=30392

# OpenLedger → Base
pnpm hardhat lz:oft:send --src-eid $OL_EID --dst-eid 30184 --amount 0.01 --to $toAddress

# Base → OpenLedger
pnpm hardhat lz:oft:send --src-eid 30184 --dst-eid $OL_EID --amount 0.01 --to $toAddress

# OpenLedger → Polygon
pnpm hardhat lz:oft:send --src-eid $OL_EID --dst-eid 30109 --amount 0.01 --to $toAddress

# Polygon → OpenLedger
pnpm hardhat lz:oft:send --src-eid 30109 --dst-eid $OL_EID --amount 0.01 --to $toAddress

# Base → Polygon
pnpm hardhat lz:oft:send --src-eid 30184 --dst-eid 30109 --amount 0.01 --to $toAddress

# Polygon → Base
pnpm hardhat lz:oft:send --src-eid 30109 --dst-eid 30184 --amount 0.01 --to $toAddress
```

---

## 8. Check Balances

```bash
# All networks at once
pnpm hardhat check:balance --address 0x...

# Single network
pnpm hardhat check:balance --address 0x... --network base
pnpm hardhat check:balance --address 0x... --network polygon
pnpm hardhat check:balance --address 0x... --network openledger
```

---

## 9. Upgrade Flow

The proxy uses OpenZeppelin's `TransparentUpgradeableProxy` (OZ v4 via hardhat-deploy). `ProxyAdmin` is owned by Wallet A.

```bash
# Deploy V2 implementation and upgrade proxy
pnpm hardhat deploy --network base --tags MockUpgrade
pnpm hardhat deploy --network polygon --tags MockUpgrade
```

The upgrade pattern:
1. Wallet B deploys the new implementation contract
2. Wallet A calls `ProxyAdmin.upgrade(proxy, newImpl)` — no reinitializer in V2

> For a real V2 with storage changes, write a proper upgrade script and add a `reinitializer(2)` function.

---

## 10. Scaffold a Fresh Instance (Reference)

If starting from scratch with the LZ template:

```bash
# Upgradeable OFT template
LZ_ENABLE_UPGRADEABLE_EXAMPLE=1 npx create-lz-oapp@latest -e oft-upgradeable

# NativeOFTAdapter template
LZ_ENABLE_NATIVE_EXAMPLE=1 npx create-lz-oapp@latest -e native-oft-adapter
```

---

## Initializer Order & OZ "Incorrect Order" Warning

### Context

`OmnichainOpen` inherits from `OFTUpgradeable` and `ERC20PermitUpgradeable`. The `initialize` function follows LayerZero's canonical pattern:

```solidity
function initialize(string memory _name, string memory _symbol, address _delegate) public initializer {
    __OFT_init(_name, _symbol, _delegate);   // ERC20 + OAppCore + OFTCore
    __Ownable_init(_delegate);                // ownership (LZ leaves this to child contracts)
    __ERC20Permit_init(_name);                // EIP-712 domain separator for permit
}
```

### Why this order

LayerZero's upgradeable contracts intentionally do **not** call `__Ownable_init` inside `__OAppCore_init`. Every level of the chain (`OFTCoreUpgradeable`, `OAppUpgradeable`, `OAppCoreUpgradeable`) documents this:

> *"Ownable is not initialized here on purpose. It should be initialized in the child contract to accommodate the different version of Ownable."*

The order `__OFT_init` -> `__Ownable_init` -> `__ERC20Permit_init` matches:

| Source | Order |
|---|---|
| LayerZero official mock (`OFTUpgradeableMock.sol` in `@layerzerolabs/oft-evm-upgradeable`) | `__OFT_init` -> `__Ownable_init` |
| This project's V2 mock (`OmnichainOpenV2Mock.sol`) | `__OFT_init` -> `__Ownable_init` -> `__ERC20Permit_init` |

### The "Incorrect order of parent initializer calls" warning

When running `npx hardhat test`, OpenZeppelin's upgrade validator emits:

```
Warning: Potentially unsafe deployment of contracts/OmnichainOpen.sol:OmnichainOpen
    Incorrect order of parent initializer calls.
    - Found: OwnableUpgradeable, ERC20Upgradeable, OAppCoreUpgradeable, ...
    - Expected: OwnableUpgradeable, OAppSenderUpgradeable, OAppReceiverUpgradeable, OFTUpgradeable, ...
```

**This warning is a known false positive.** Root causes:

1. **LayerZero's `__OApp_init` uses `_unchained` no-ops** for `OAppSenderUpgradeable` and `OAppReceiverUpgradeable`. The OZ plugin cannot detect these contracts as initialized through its static analysis, so it reports `OAppCoreUpgradeable` in the "found" list instead of `OAppSenderUpgradeable`/`OAppReceiverUpgradeable` in the "expected" list.

2. **`__OFT_init` calls `__ERC20_init` before `__OFTCore_init`** internally. The OZ plugin expects C3 linearized order (OFTCore before ERC20), but this is the library's internal implementation — not something child contracts can change.

3. **Documented OZ issue**: [OpenZeppelin/openzeppelin-upgrades#1121](https://github.com/OpenZeppelin/openzeppelin-upgrades/issues/1121) — the plugin cannot correctly trace nested `_unchained` initializer calls in multi-layer inheritance.

### Proof: functionally correct

- `endpoint.setDelegate()` (called inside `__OAppCore_init`) does **not** require `onlyOwner` — it is permission-free
- No initializer in the chain depends on Ownable being set first
- All 21 Hardhat tests pass

### Verdict

**Ignore the warning.** It is a static analysis limitation of the OZ upgrade validator when used with LayerZero's multi-layer upgradeable contracts. The runtime behavior is correct and matches production usage by other protocols.

---

## References

- [Sophon — OFT example](https://github.com/sophon-org/sophon-oft)
- [LayerZero Docs — OApp Standard](https://docs.layerzero.network/v2/concepts/applications/oapp-standard)
- [LayerZero Docs — Message Execution Options](https://docs.layerzero.network/v2/developers/evm/protocol-gas-settings/options)
