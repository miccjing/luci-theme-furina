<div align="center">

<img src="htdocs/luci-static/furina/img/overview-avatar.webp" width="72" height="72" alt="Furina">

# luci-theme-furina

[English](README.md) · **简体中文**

</div>

Furina 是 OpenWrt / ImmortalWrt 的 **LuCI 管理界面主题**。它给现有的 LuCI 页面换上带壁纸的毛玻璃布局、可折叠侧栏和明暗模式，并在「状态 → 概览」集中展示接口流量、系统资源和已发现设备。桌面、平板和手机使用同一套界面。

壁纸和头像位于 `htdocs/luci-static/furina/img/`。

## 主题截图

截图来自本地预览，使用模拟数据。

![概览](docs/screenshots/overview.webp)

![设置](docs/screenshots/settings.webp)

![登录](docs/screenshots/login.webp)

## 功能

- **仪表盘**（状态 → 概览）：可选接口的实时流量图、CPU / 内存 / 存储圆环、内存构成条、负载迷你图、连接数、运行时间、温度传感器（热区与 hwmon）、外网 IPv4/IPv6、已发现设备和网络接口状态。LuCI 原有的状态信息保留在「显示详细状态」里，收起时停止轮询。
- **设备上下行网速**：检测到已有的 `nlbwmon` 采集服务后，读取按 MAC 汇总的计数，按其现有采样周期显示平均网速（通常 30 秒，界面最快 5 秒）。仅包含本机观测到的流量，桥接、流量卸载及经过其他网关的流量可能不完整。主题不会安装或启动采集服务，不修改采样设置、防火墙或卸载规则。不支持时保留原设备列表；首次采样、记录缺失或计数重置时显示 `—`。页面隐藏时暂停读取，DHCP 租约与剩余时间独立刷新。
- **已发现设备**：合并 DHCPv4/v6 租约、Wi‑Fi 关联列表（频段和信号）与 IPv4 ARP 邻居，按 MAC 去重。关闭本机 DHCP 服务后，仍可发现邻居和 Wi‑Fi 设备；LAN 自身通过 DHCP 获取地址也受支持。列表区分网关、邻居记录和 DHCP 租约，不把缺少本机租约的设备标为固定 IP；根据主机名和 MAC 厂商前缀识别品牌（35 个品牌，约 9200 条 IEEE OUI 前缀）。数量表示本机已发现的设备，可能包含离线设备，不代表全网实时在线数。自动排除可识别的独立上联接口；共用 LAN 的网关保留并标注。没有名为 `lan` 的接口时，自定义接口的角色可能无法判定，会保留不确定接口的发现结果。
- **LuCI 菜单**沿用系统的页面结构，侧栏支持图标和折叠。
- **毛玻璃侧栏**，可收起为只显示图标的窄栏（点侧栏边缘的圆形按钮，或按 <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>\\</kbd>），鼠标悬停图标弹出子菜单。
- 右上角切换**浅色 / 深色 / 跟随系统**，左下角**切换语言**（列出所有已安装的 LuCI 语言）。主题文案内置英文、简体中文、繁体中文、德语、西班牙语、法语、意大利语、日语、韩语、巴西葡萄牙语、俄语、土耳其语和越南语，其他语言可在 `po/` 中以 gettext 文件补充。
- **键盘与触屏友好**：分段按钮支持方向键，手机抽屉菜单管理焦点，收起的侧栏可点按、<kbd>Enter</kbd> 或 <kbd>→</kbd> 打开子菜单。
- **适配手机**：侧栏变为抽屉，表格自动变成卡片。
- 与架构无关，所有路由器通用一个主题包。

## 安装与构建

将主题源码放到 ImmortalWrt/OpenWrt 的 `package/luci-theme-furina/`，然后运行：

```sh
make package/luci-theme-furina/compile V=s
```

通过固件自带的包管理器安装生成的主题包。手动切换主题可在 LuCI 的「系统 → 系统 → 语言和界面」选择 Furina。需要单独构建 opkg 软件包时，可运行 `sh scripts/build-ipk.sh`。

修改样式后运行 `python3 scripts/build-css.py`。本地预览用 `python3 scripts/build-demo.py` 生成。开发检查见 [测试说明](tests/README.md)。

## 仓库结构

- `styles/` 是 CSS 源码。修改后运行 `python3 -I scripts/build-css.py`，一并提交生成的运行时 CSS。
- `htdocs/`、`ucode/`、`root/` 与 `po/` 是 LuCI 打包输入。随包保留运行时资源，固件构建无需 Node.js。
- `preview/` 是演示源码，`tests/` 是开发测试。演示输出 `dist/` 可重建，已加入 Git 忽略列表。
- 提交前可运行 `npm run check` 与 `npm test`。浏览器测试的环境要求见 [测试说明](tests/README.md)。

## 声明

- 上游主题为 [mrjoechen/luci-theme-carbon](https://github.com/mrjoechen/luci-theme-carbon)。衍生代码声明见 [NOTICE](NOTICE)。
- 品牌图标：[Simple Icons](https://simpleicons.org)（CC0 1.0），所有商标归各自所有者。
- MAC 厂商前缀：IEEE Registration Authority MA-L 注册表。
- 组件行为参照官方 `luci-theme-bootstrap`。

本项目采用 [Apache License 2.0](LICENSE) 许可。
