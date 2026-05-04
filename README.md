<h1 align="center">OPEN Token — Hybrid Cross-Chain Bridging</h1>

<p align="center">NativeOFTAdapter on OpenLedger + Upgradeable OFT on Base and Polygon, powered by LayerZero V2.</p>

---

## Table of Contents

- [Architecture Overview](#architecture-overview)
- [Bridge Topology](#bridge-topology)
- [Contract Addresses](#contract-addresses)
- [Requirements](#requirements)
- [Quick Start](#quick-start)
- [Key Commands](#key-commands)
- [Further Reading](#further-reading)

---

## Architecture Overview

The OPEN token was originally minted on Ethereum as an ERC-20 and is canonically bridged to OpenLedger, where it functions as the native gas token (OPEN). OpenLedger is an OP Stack Layer-2 network.

### Design Principles

- **Preserve existing infrastructure** — the Ethereum ↔ OpenLedger OP Stack bridge and the Ethereum ↔ BNB LayerZero path are unchanged.
- **Introduce OpenLedger native bridging** — a LayerZero `NativeOFTAdapter` on OpenLedger enables direct OPEN bridging to Base, Polygon, and other supported chains.
- **Strict isolation** — the two bridge systems do not cross-connect. The NativeAdapter will **not** peer with Ethereum or BNB Chain.
- **Supply safety** — no overlapping mint logic, no double-mint risk.

### Token Roles

| Network | Representation | Bridge Mechanism |
|---------|---------------|-----------------|
| Ethereum Mainnet | ERC-20 OPEN | Source token |
| OpenLedger L2 | Native OPEN (gas token) | OP Stack canonical bridge |
| BNB Chain | OFT OPEN | LayerZero OFTAdapter (Ethereum ↔ BNB only) |
| Base | OFT OPEN | LayerZero NativeAdapter (OpenLedger ↔ Base) |
| Polygon | OFT OPEN | LayerZero NativeAdapter (OpenLedger ↔ Polygon) |

---

## Bridge Topology

```
Ethereum (ERC-20 OPEN)
  │
  ├── OP Stack Bridge ──► OpenLedger (Native OPEN)
  │                           │
  │                           │  LayerZero NativeAdapter
  │                           │
  │                           ├──────────────► Base (OFT OPEN)
  │                           │
  │                           └──────────────► Polygon (OFT OPEN)
  │
  └── LayerZero OFTAdapter ──► BNB Chain (OFT OPEN)
```

The two bridge paths (Ethereum-originated and OpenLedger-originated) operate independently and do not interconnect.

### LayerZero Endpoint IDs

| Network | EID |
|---------|-----|
| OpenLedger | `30392` |
| Base | `30184` |
| Polygon | `30109` |

---

## Contract Addresses

### Existing (Unchanged)

| Network | Type | Address |
|---------|------|---------|
| Ethereum | OPEN Token | `0xa227cc36938f0c9e09ce0e64dfab226cad739447` |
| Ethereum | OFTAdapter | `0xb548a9d3e8a3fbd821bd52fb915d752bdc8cf679` |
| BNB Chain | OFT | `0xa227cc36938f0c9e09ce0e64dfab226cad739447` |

### New (This Deployment)

| Network | Type | Address |
|---------|------|---------|
| OpenLedger | NativeOFTAdapter (`OpenOFTAdapter`) | see `deployments/openledger/` |
| Base | Upgradeable OFT Proxy (`OmnichainOpen`) | see `deployments/base/` |
| Polygon | Upgradeable OFT Proxy (`OmnichainOpen`) | see `deployments/polygon/` |

---

## Requirements

| Tool | Version |
|------|---------|
| Node.js | `>= 18.16.0` |
| pnpm | recommended |
| forge | `>= 0.2.0` — required for Foundry tests and gas profiling |

---

## Quick Start

```bash
# 1. Install dependencies
pnpm install

# 2. Copy and fill environment variables
cp .env.example .env

# 3. Compile
pnpm compile:hardhat && forge build

# 4. Run tests
pnpm test:hardhat
forge test -vvv
```

See [docs/doc.md](docs/doc.md) for full deployment and upgrade instructions.

---

## Key Commands

### Deploy

```bash
# OpenLedger — NativeOFTAdapter
pnpm hardhat deploy --network openledger --tags OpenOFTAdapter

# Base and Polygon — Upgradeable OFT
pnpm hardhat deploy --network base --tags DeterministicAddr-OmnichainOpen
pnpm hardhat deploy --network polygon --tags DeterministicAddr-OmnichainOpen
```

**Why two wallets (Wallet A + Wallet B)?**

The OPEN token already exists at the same address on both Ethereum and BNB Chain (`0xa227...`). To maintain a consistent identity across all networks, the OFT proxy on Base and Polygon must also land at the same address on both chains.

Contract addresses from a regular `CREATE` are deterministic: they are derived from the deployer's address and their current nonce. By controlling who deploys what and at which nonce, we can guarantee the same proxy address on every EVM chain:

| Wallet | Action | Nonce | Result |
|--------|--------|-------|--------|
| Wallet B | deploys `ProxyAdmin` | 0 | same `ProxyAdmin` address on Base and Polygon |
| Wallet A | deploys `TransparentUpgradeableProxy` | 0 | same proxy address on Base and Polygon |
| Wallet B | deploys `Implementation` | 1 | same implementation address on Base and Polygon |

Both Wallet A and Wallet B must have nonce 0 on each target chain before deployment. Verify this before deploying:

```bash
cast nonce <WALLET_B_ADDRESS> --rpc-url $RPC_URL_BASE
cast nonce <WALLET_B_ADDRESS> --rpc-url $RPC_URL_POLYGON
```

This is why the deploy tag is `DeterministicAddr-OmnichainOpen` and why `lz:deploy` is not used — `lz:deploy` only supports a single deployer account and would break the two-wallet nonce pattern.

### Wire

```bash
pnpm hardhat lz:oapp:wire --oapp-config layerzero.config.ts
```

### Send Tokens

```bash
# OpenLedger → Base
pnpm hardhat lz:oft:send --src-eid 30392 --dst-eid 30184 --amount 0.01 --to <ADDRESS>

# Base → OpenLedger
pnpm hardhat lz:oft:send --src-eid 30184 --dst-eid 30392 --amount 0.01 --to <ADDRESS>

# Base → Polygon
pnpm hardhat lz:oft:send --src-eid 30184 --dst-eid 30109 --amount 0.01 --to <ADDRESS>
```

### Upgrade (future)

```bash
pnpm hardhat deploy --network base --tags MockUpgrade
pnpm hardhat deploy --network polygon --tags MockUpgrade
```

---

## Further Reading

- [docs/doc.md](docs/doc.md) — full setup, deployment, wiring, and upgrade guide
- [docs/ops.md](docs/ops.md) — operational runbook: validate, smoke test, send, monitor
- [LayerZero OFT Standard](https://docs.layerzero.network/v2/concepts/applications/oft-standard)
- [LayerZero Message Execution Options](https://docs.layerzero.network/v2/developers/evm/protocol-gas-settings/options)
