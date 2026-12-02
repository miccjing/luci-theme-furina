<div align="center">

<img src="htdocs/luci-static/furina/img/overview-avatar.webp" width="72" height="72" alt="Furina">

# luci-theme-furina

**English** · [简体中文](README.zh-CN.md)

</div>

Furina is a **LuCI administration theme** for OpenWrt and ImmortalWrt. It gives existing LuCI pages a wallpaper-backed glass layout, a collapsible sidebar, and light and dark modes. Its Status → Overview dashboard brings interface traffic, system resources, and discovered devices together on desktop, tablet, and phone.

Wallpapers and the overview avatar are stored in `htdocs/luci-static/furina/img/`.

## Screenshots

Local preview with simulated data.

![Overview](docs/screenshots/overview.webp)

![Settings](docs/screenshots/settings.webp)

![Login](docs/screenshots/login.webp)

Furina is derived from [luci-theme-carbon](https://github.com/mrjoechen/luci-theme-carbon). See [NOTICE](NOTICE).

## Features

- **Dashboard** on *Status → Overview*: live traffic chart for any interface, CPU / memory / storage rings, memory breakdown, load sparkline, connection count, uptime, temperature sensors (thermal zones and hwmon), WAN IPv4/IPv6, connected devices and interface status. LuCI's original status widgets are kept behind *Show detailed status* and stop polling while collapsed.
- **Device upload/download speeds**: when an existing `nlbwmon` collector is available, Furina reads its per-MAC counters and displays sampled averages at the configured collection interval (normally 30 seconds, minimum display interval 5 seconds). Only traffic observed by this router is included; bridge traffic, offloaded traffic and traffic through other gateways may be missing. The theme does not install or start a collector, change its settings, or modify firewall/offload rules. Unsupported systems keep the existing device list; initial samples, missing records and counter resets show `—`. Reads pause while the page is hidden. DHCP leases and their remaining time are independent of speed readings.
- **Discovered devices** — DHCPv4/v6 leases, Wi‑Fi stations (band and signal) and IPv4 ARP neighbours are merged by MAC. Discovery still works with the local DHCP server disabled, including when LAN obtains its own address by DHCP. Gateways, neighbour entries and DHCP leases are labelled separately; a missing local lease does not imply a fixed IP. Devices are recognised by hostname and MAC vendor prefix (35 brands, ~9,200 IEEE OUI prefixes). The count includes devices known to this router, possibly offline ones, and is not a live census of the entire network. Recognisable separate uplinks are excluded; a gateway sharing LAN is retained and labelled. Without an interface named `lan`, custom interface roles may be ambiguous, so discoveries on those interfaces are retained.
- **LuCI navigation** with sidebar icons and a collapsible rail.
- **Frosted-glass sidebar** that collapses into an icon rail (button on the sidebar edge or <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>\\</kbd>); hovering a rail icon opens its sub-menu.
- **Light / dark / auto** theme switch (top-right) and a **language switch** (bottom-left) for every installed LuCI language. Theme strings ship in English, Simplified and Traditional Chinese, German, Spanish, French, Italian, Japanese, Korean, Brazilian Portuguese, Russian, Turkish and Vietnamese; more can be added as gettext files in `po/`.
- **Keyboard and touch friendly** — arrow keys in segmented controls, a focus-managed phone drawer, and rail sub-menus that open with a tap, <kbd>Enter</kbd> or <kbd>→</kbd>.
- **Mobile friendly** — drawer navigation and tables that reflow into cards.
- Existing LuCI pages and plugins keep working;
- Architecture independent: one theme package for every router.

## Installation and build

Place the source in `package/luci-theme-furina/` in the OpenWrt or ImmortalWrt tree and run:

```sh
make package/luci-theme-furina/compile V=s
```

Install the generated theme package with the firmware's package manager. Select Furina under System → System → Language and Style. To build an opkg package separately, run `sh scripts/build-ipk.sh`.

Regenerate the stylesheet with `python3 scripts/build-css.py` after editing it. Build the static preview with `python3 scripts/build-demo.py`. See the [test guide](tests/README.md) for development checks.

## Notices

- Brand glyphs: [Simple Icons](https://simpleicons.org) (CC0 1.0). All trademarks belong to their respective owners.
- MAC vendor prefixes: IEEE Registration Authority MA-L registry.
- Widget behaviour follows the official `luci-theme-bootstrap`.

Licensed under [Apache License 2.0](LICENSE).
