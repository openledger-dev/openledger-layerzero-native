# Ops — Compile, Test & Deploy

This file covers version checks, running tests, and the full deploy lifecycle.

---

## Version Checks

Run these before starting to confirm your environment matches what this project expects.

```bash
# Node / pnpm
node --version          # expect v18+
pnpm --version          # expect v8+

# Solidity compilers
forge --version         # foundry

slither --version
myth version
```

---

## Security Tools

| # | Tool | Type | Install | Purpose |
|---|---|---|---|---|
| 1 | **Slither** | Static analysis | `pip install slither-analyzer` | Broad vulnerability detection, upgrade safety |
| 2 | **Mythril** | Symbolic execution | `pip install mythril` | Deep logic bugs, integer overflow, reentrancy |
| 3 | **solhint** | Linting | npm (already installed) | Bad patterns, known anti-patterns |
| 4 | **hardhat-storage-layout** | Storage inspection | npm (already installed) | Storage slot collisions on upgrades |
| 5 | **solidity-coverage** | Test coverage | npm (already installed) | Untested code paths |
| 6 | **hardhat-gas-reporter** | Gas profiling | npm (already installed) | Inefficient functions |
| 7 | **Foundry fuzz** | Fuzz testing | built into `forge` | Input boundary bugs, edge cases |

### Run Security Checks

```bash
# Linting
pnpm run lint:sol

# Coverage
npx hardhat coverage

# Gas report
REPORT_GAS=true pnpm test:hardhat

# Storage layout — run after any storage variable changes
npx hardhat compile && npx hardhat check
```

### Slither

```bash
slither --version

# Scope to production contracts only
slither . \
  --include-paths "contracts/OpenOFTAdapter.sol|contracts/OmnichainOpen.sol" \
  --config-file slither.config.json
```

### Mythril

```bash
myth version
myth list-detectors

# Flatten production contracts first
mkdir -p flattened
npx hardhat flatten contracts/OpenOFTAdapter.sol > flattened/OpenOFTAdapter.flat.sol
npx hardhat flatten contracts/OmnichainOpen.sol > flattened/OmnichainOpen.flat.sol

# Analyze — full run
myth analyze flattened/OpenOFTAdapter.flat.sol \
  --solv 0.8.34 \
  --max-depth 10 \
  --parallel-solving \
  --execution-timeout 600 \
  --solver-timeout 20000

myth analyze flattened/OmnichainOpen.flat.sol \
  --solv 0.8.34 \
  --max-depth 10 \
  --parallel-solving \
  --execution-timeout 600 \
  --solver-timeout 20000
```

---

## Compile

```bash
# Hardhat
pnpm compile:hardhat

# Forge
forge build

# Both
pnpm compile:hardhat && forge build
```

---

## Test

### Hardhat

```bash
# Run all hardhat tests
pnpm test:hardhat

# With gas report
REPORT_GAS=true pnpm test:hardhat

# Coverage
pnpm hardhat coverage

# Storage layout (run after any variable changes)
npx hardhat compile && npx hardhat check
```

### Known Warning: "Incorrect order of parent initializer calls"

When running Hardhat tests, the OZ upgrade validator emits warnings about incorrect initializer order in `OmnichainOpen.sol`. **This is a known false positive** caused by the LayerZero library's internal use of `_unchained` no-ops that the OZ plugin cannot trace.

- **Root cause**: LayerZero library internals (`__OApp_init`, `__OFT_init`), not our code
- **Affects**: All LayerZero OFTUpgradeable projects
- **OZ issue**: [openzeppelin-upgrades#1121](https://github.com/OpenZeppelin/openzeppelin-upgrades/issues/1121)
- **Action**: Safe to ignore. See `doc.md` section "Initializer Order & OZ Warning" for full analysis.

The `unsafeAllow.state-variable-immutable` and `unsafeAllow.constructor` warnings are expected and required for LayerZero's immutable endpoint address pattern with `_disableInitializers()`.

### Forge — Unit Tests

```bash
# All foundry tests
forge test -vvv

# Specific file
forge test --match-path test/foundry/MyOFTUpgradeable.t.sol -vvv

# Unit tests only (skip fuzz)
forge test --match-test "test_" --match-path test/foundry/MyOFTUpgradeable.t.sol -vvv
```

### Forge — Fuzz Tests

```bash
# All fuzz tests in Fuzz.t.sol (default 256 runs)
forge test --match-path test/foundry/Fuzz.t.sol -vvv

# More runs for deeper coverage
forge test --match-path test/foundry/Fuzz.t.sol --fuzz-runs 2000 -vvv

# Specific fuzz test
forge test --match-test testFuzz_round_trip -vvv
forge test --match-test testFuzz_adapter_send_to_upgradeable_oft -vvv

# Specific fuzz test with run count
forge test --match-test testFuzz_adapter_send_to_upgradeable_oft --fuzz-runs 1000 -vvv

# All tests with fuzz runs
forge test --fuzz-runs 2000 -vvv
```

Verbosity: `-v` minimal · `-vvv` traces on failure · `-vvvv` all traces

---

## Deploy

### Networks

| Network | EID |
|---|---|
| OpenLedger | `30392` |
| Base | 30184 |
| Polygon | 30109 |

### Wallet Roles

| Named Account | Index | Key | Role |
|---|---|---|---|
| `deployer` / `proxyDeployer` | 0 | `PRIVATE_KEY_A` | Proxy deploy (nonce 0 → deterministic), OFT delegate, adapter owner, wiring |
| `adminImplDeployer` | 1 | `PRIVATE_KEY_B` | ProxyAdmin + Implementation deploy |

> **PRIVATE_KEY_A must have nonce 0 on each chain before running `DeterministicAddr-OmnichainOpen`.**
> Check: `cast nonce <WALLET_A_ADDRESS> --rpc-url $RPC_URL_BASE`
> Check: `cast nonce <WALLET_A_ADDRESS> --rpc-url $RPC_URL_POLYGON`

### Step 1 — Deploy Adapter (native chain)

```bash
pnpm hardhat deploy --network openledger --tags OpenOFTAdapter
```

### Step 2 — Deploy Upgradeable OFT (other chains)

```bash
# Base
pnpm hardhat deploy --network base --tags DeterministicAddr-OmnichainOpen

# Polygon
pnpm hardhat deploy --network polygon --tags DeterministicAddr-OmnichainOpen
```

### Step 3 — Wire (enable cross-chain messaging)

```bash
pnpm hardhat lz:oapp:wire --oapp-config layerzero.config.ts
```

---

## Transfer Roles to the Multisig Wallet

### Pre-flight — Verify Config

Before running any commands, confirm the following values are set correctly in `layerzero.config.ts` and `hardhat.config.ts`:

| Field | Expected value |
|---|---|
| `ownerAddr` | multisig address |
| `delegateAddr` | multisig address |
| `safeAddress` | multisig address |
| `safeUrl` | Safe transaction API URL for the target network |

<details>
<summary>Reference snippets</summary>

**`layerzero.config.ts`**
```typescript
// Owner / delegate — multisig
const ownerAddr    = '<multisig-address>'
const delegateAddr = '<multisig-address>'
```

**`hardhat.config.ts`**
```typescript
'<network>': {
    eid: EndpointId.<NETWORKID>,
    url: process.env.RPC_URL_<NETWORK>,
    accounts,
    safeConfig: {
        safeUrl:     '<safe-transaction-api-url>',
        safeAddress: '<multisig-address>'
    }
}
```
</details>

---

### Step 1 — Change Delegate

Update `delegateAddr` in `layerzero.config.ts`, then wire:

```bash
npx hardhat lz:oapp:wire --oapp-config layerzero.config.ts
```

### Step 2 — Transfer Ownership

> **Always change the delegate before the owner.**

Update `ownerAddr` in `layerzero.config.ts`, then transfer:

```bash
npx hardhat lz:ownable:transfer-ownership --oapp-config layerzero.config.ts
```

### Step 3 — Safe Wire (if needed)

> Only required when the delegate and owner are both set to the Safe multisig address.

```bash
npx hardhat lz:oapp:wire --safe --oapp-config layerzero.config.ts
```

---

## Read Config

```bash
pnpm hardhat lz:oapp:peers:get
pnpm hardhat lz:oapp-read:config:get
```

---

## Verify

```bash
export ETHERSCAN_API_KEY="your_key"

# Adapter — OpenLedger
ls deployments/openledger
npx @layerzerolabs/verify-contract \
  -n openledger \
  -u https://scan.openledger.xyz:443/api \
  -k empty \
  --contracts OpenOFTAdapter

# OFT — Base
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

## Upgrade (Mock V2)

```bash
# Deploy V2 implementation + upgrade proxy
pnpm hardhat deploy --network base --tags MockUpgrade
pnpm hardhat deploy --network polygon --tags MockUpgrade

# Verify V2 implementation
npx @layerzerolabs/verify-contract \
  -n base \
  -u https://api.etherscan.io/v2/api \
  -k $ETHERSCAN_API_KEY \
  --contracts OmnichainOpenV2Mock

npx @layerzerolabs/verify-contract \
  -n polygon \
  -u https://api.etherscan.io/v2/api \
  -k $ETHERSCAN_API_KEY \
  --contracts OmnichainOpenV2Mock
```

> `MockUpgrade` uses OZ v4 `ProxyAdmin.upgrade(proxy, impl)` — no reinitializer call.

---

## Send (Cross-Chain)

> EIDs: OpenLedger = `30392`, Base = `30184`, Polygon = `30109`

```bash
export toAddress=0x...
export OL_EID=30392

# OpenLedger → Base
pnpm hardhat lz:oft:send --src-eid $OL_EID --dst-eid 30184 --amount 0.0011 --to $toAddress

# Base → OpenLedger
pnpm hardhat lz:oft:send --src-eid 30184 --dst-eid $OL_EID --amount 0.0011 --to $toAddress

# OpenLedger → Polygon
pnpm hardhat lz:oft:send --src-eid $OL_EID --dst-eid 30109 --amount 0.0011 --to $toAddress

# Polygon → OpenLedger
pnpm hardhat lz:oft:send --src-eid 30109 --dst-eid $OL_EID --amount 0.0011 --to $toAddress

# Base → Polygon
pnpm hardhat lz:oft:send --src-eid 30184 --dst-eid 30109 --amount 0.0011 --to $toAddress

# Polygon → Base
pnpm hardhat lz:oft:send --src-eid 30109 --dst-eid 30184 --amount 0.0011 --to $toAddress
```

---

## Check Balance

```bash
# All configured networks at once (no --network flag)
pnpm hardhat check:balance --address 0x...

# Single network
pnpm hardhat check:balance --address 0x... --network openledger
pnpm hardhat check:balance --address 0x... --network base
pnpm hardhat check:balance --address 0x... --network polygon
```

**Per-network output:**

| Network | What is shown |
|---|---|
| `openledger` | Native OPEN balance + OPEN locked in `OpenOFTAdapter` (= total bridged out) |
| `base` | Native ETH balance + OPEN balance from `OmnichainOpen` proxy |
| `polygon` | Native MATIC balance + OPEN balance from `OmnichainOpen` proxy |

> Contract addresses are read from `deployments/<network>/` — no manual input required.

---

## Gas Profiling (lzReceive / lzCompose)

Profile actual gas usage on a live network before setting enforced options in `layerzero.config.ts`.
Output includes avg, min, max, and a recommended value with a 20% buffer.

### lzReceive

```bash
pnpm gas:lzReceive \
  $RPC_URL_BASE \
  <endpointAddress> \
  <srcEid> \
  <senderOAppAddress> \
  <dstEid> \
  <receiverOAppAddress> \
  <messageHex> \
  <msgValueWei> \
  <numOfRuns>
```

### lzCompose

```bash
pnpm gas:lzCompose \
  $RPC_URL_BASE \
  <endpointAddress> \
  <srcEid> \
  <senderOAppAddress> \
  <dstEid> \
  <receiverOAppAddress> \
  <composerAddress> \
  <composeMsgHex> \
  <msgValueWei> \
  <numOfRuns>
```

### Parameters

| Parameter | Description |
|---|---|
| `rpcUrl` | RPC URL for the destination chain |
| `endpointAddress` | Deployed LayerZero `EndpointV2` address on that chain |
| `srcEid` | Source endpoint ID (uint32) |
| `sender` | Source OApp address |
| `dstEid` | Destination endpoint ID (uint32) |
| `receiver` | Destination OApp address |
| `composer` | lzCompose only — composer contract address |
| `message` / `composeMsg` | Message payload as hex bytes (e.g. `0x`) |
| `msgValue` | ETH in wei to send with the call (usually `0`) |
| `numOfRuns` | Number of runs — more runs = more accurate average |

### Example (Base destination, 20 runs)

```bash
pnpm gas:lzReceive \
  $RPC_URL_BASE \
  0x1a44076050125825900e736c501f859c50fE728c \
  <srcEid> \
  <senderOAppAddress> \
  30184 \
  <OmnichainOpen_on_base> \
  <messageHex> \
  0 \
  20
```

### Update `layerzero.config.ts` after profiling

```typescript
gas: <avg_gas * 1.2>   // replace 80000 with profiled value + 20% buffer
```

---

## Scripts

### `pnpm validate:deployments` — scripts/validateDeployments.ts

Derives Wallet A (`PRIVATE_KEY_A`) and Wallet B (`PRIVATE_KEY_B`) addresses from `.env`, then for each chain fetches each wallet's current nonce and prints the predicted contract addresses via nonce-based CREATE:

- Wallet A nonce 0 → Proxy address
- Wallet B nonce 0 → ProxyAdmin address
- Wallet B nonce 1 → Implementation address

Warns if Wallet A's nonce is not 0 (the Proxy won't land at the nonce-0 prediction). Run this **before** deploying to confirm the wallets are fresh.

```bash
pnpm validate:deployments
```

---

### `pnpm oft:smoke-test` — scripts/oftSmokeTest.ts

Single-chain OFT smoke test. Runs on `base` or `polygon` (openledger is a `NativeOFTAdapter` with no ERC20 to test).

Read checks: `name`, `symbol`, `decimals`, `totalSupply`, `balanceOf`, `nonces`, `DOMAIN_SEPARATOR`, `owner`, `endpoint`, `sharedDecimals`, `peers`, `enforcedOptions`, `approvalRequired`, `oftVersion`.

Write checks (skipped if balance is 0):
- `transfer` to self
- `approve` + confirm allowance
- `transferFrom` via allowance
- `permit` — full EIP-2612 off-chain signature → on-chain

Test amount: 1 token if balance ≥ 1, else 10% of balance.

```bash
pnpm oft:smoke-test -- --network base
pnpm oft:smoke-test -- --network polygon
```

Optional: drain the signer's balance at the end:

```bash
pnpm oft:smoke-test -- --network base --send-all-to 0xAddress
```

---

## Full Lifecycle Order

| # | Step |
|---|---|
| 1 | `pnpm compile:hardhat && forge build` |
| 2 | `pnpm test:hardhat` |
| 3 | `forge test --fuzz-runs 2000 -vvv` |
| 4 | `pnpm validate:deployments` |
| 5 | Deploy `OpenOFTAdapter` → **openledger** |
| 6 | Deploy `DeterministicAddr` → **base**, **polygon** |
| 7 | `lz:oapp:wire` |
| 8 | Read and verify config (`lz:oapp:peers:get`, `lz:oapp-read:config:get`) |
| 9 | Verify all contracts on block explorers |
| 10 | Test cross-chain sends |
| 11 | Re-profile gas on mainnet → update `layerzero.config.ts` → re-wire if needed |
| 12 | **Transfer roles to the multisig wallet** (delegate → owner → safe wire) |
| 13 | Deploy upgrade (when ready) → **base**, **polygon** |
| 14 | Verify upgraded contracts |
