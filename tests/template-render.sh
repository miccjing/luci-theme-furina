#!/bin/sh
# Render the theme templates with OpenWrt's ucode (run inside an OpenWrt rootfs
# container with the repository mounted at /source).
set -eu
T=/source/ucode/template/themes/furina
render() { ucode /source/tests/render-template.uc "$@"; }
fail() { echo "FAIL: $*" >&2; exit 1; }

mkdir -p /www /usr/share/furina
cp -R /source/htdocs/. /www/
cp /source/root/usr/share/furina/version /usr/share/furina/version
v=$(cat /usr/share/furina/version)

out=$(render "$T/header.ut" zh-cn)
printf '%s' "$out" | grep -q "cascade.css?v=$v\"" || fail "css version"
printf '%s' "$out" | grep -q "js/theme.js?v=$v\"" || fail "js version"
printf '%s' "$out" | grep -q "/luci-static/furina/i18n/zh-cn.js?v=$v\"" || fail "zh-cn catalogue"
printf '%s' "$out" | grep -q 'id="topmenu"' || fail "app shell"
printf '%s' "$out" | grep -q '<b>' && fail "hostname not stripped"
render "$T/header.ut" zh_Hant | grep -q '/i18n/zh-tw.js' || fail "zh_Hant alias"
render "$T/header.ut" zh-hans | grep -q '/i18n/zh-cn.js' || fail "zh-hans alias"
render "$T/header.ut" en | grep -q '/i18n/' && fail "english loads no catalogue"
render "$T/header.ut" '../x' | grep -q '/i18n/' && fail "unsafe language code"
render "$T/header.ut" en login | grep -q 'fm-login-card' || fail "login layout"
render "$T/header.ut" en login | grep -q 'Test Router' && fail "login page shows the device model"
render "$T/header.ut" en | grep -q '<small>Test Router</small>' || fail "sidebar shows the device model"
render "$T/footer.ut" en | grep -q "L.require('menu-furina')" || fail "footer"
render "$T/header.ut" en | grep -q 'src="/luci-static/furina/img/overview-avatar.webp" alt="">' || fail "default logo"
rm /usr/share/furina/version
render "$T/header.ut" en | grep -q 'js/theme.js?v=dev"' || fail "missing version file falls back to dev"
echo "templates render OK ($v)"
