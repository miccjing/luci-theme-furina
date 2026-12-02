'use strict';

/*
 * Browser tests against the static preview (no router needed):
 *   npm install && npx playwright install chromium && npm run test:browser
 *
 * - tests/navigation.html regression page at phone width
 * - preview pages in zh/en × light/dark × desktop/phone: no script errors,
 *   screenshots written to .cache/screenshots for review
 * - dashboard data (devices, Wi‑Fi, IPv6, sensors, traffic picker)
 * - keyboard / touch / drawer accessibility
 * - the minified release build computes the same styles as the sources
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const SHOTS = path.join(ROOT, '.cache', 'screenshots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

let server, base, browser, minRoot;

function serve(roots) {
	return http.createServer((req, res) => {
		const url = new URL(req.url, 'http://x');
		const [, mount, ...rest] = url.pathname.split('/');
		const root = roots[mount];
		const file = root && path.resolve(root, decodeURIComponent(rest.join('/')));
		if (!file || !file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
			res.writeHead(404); res.end(); return;
		}
		res.writeHead(200, { 'content-type': (TYPES[path.extname(file)] || 'application/octet-stream') + '; charset=utf-8' });
		fs.createReadStream(file).pipe(res);
	});
}

test.before(async () => {
	minRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'furina-min-'));
	for (const dir of ['htdocs', 'preview'])
		fs.cpSync(path.join(ROOT, dir), path.join(minRoot, dir), { recursive: true });
	execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'minify.mjs'), minRoot], { stdio: 'pipe' });
	server = serve({ src: ROOT, min: minRoot });
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	base = 'http://127.0.0.1:' + server.address().port;
	browser = await chromium.launch({ executablePath: process.env.FURINA_TEST_BROWSER || undefined });
	fs.mkdirSync(SHOTS, { recursive: true });
});

test.after(async () => {
	if (browser) await browser.close();
	if (server) server.close();
	if (minRoot) fs.rmSync(minRoot, { recursive: true, force: true });
});

async function open(url, { width = 1280, height = 900, appearance = 'light', storage = {}, touch = false } = {}) {
	const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, colorScheme: appearance === 'dark' ? 'dark' : 'light' });
	await context.addInitScript((items) => {
		for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v);
	}, Object.assign({ 'furina.appearance': appearance }, storage));
	const page = await context.newPage();
	const errors = [];
	page.on('pageerror', (e) => errors.push(e.message));
	page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
	await page.goto(base + url);
	return { page, context, errors };
}

/* every async source has rendered: leases, Wi‑Fi stations, sensors, languages */
const dashboardReady = (page) => page.waitForFunction(() =>
	document.querySelectorAll('.fm-device-list li').length >= 8 && document.querySelector('.fm-tag-wifi') &&
	document.querySelectorAll('.fm-kv li').length >= 3 && document.querySelector('.fm-lang .fm-lb'));

test('side-router discovery works without DHCP and distinguishes neighbours, gateways and lease records', async () => {
	const mock = fs.readFileSync(path.join(ROOT, 'preview', 'mock.js'), 'utf8');
	for (const scenario of [
		{ proto: 'static', leases: 'empty', lang: 'en' },
		{ proto: 'dhcp', leases: 'empty', lang: 'en' },
		{ proto: 'dhcp', leases: 'unavailable', lang: 'en' },
		{ proto: 'static', leases: 'retained', lang: 'en' },
		{ proto: 'dhcp', leases: 'empty', lang: 'zh-Hans' }
	]) {
		const context = await browser.newContext();
		const page = await context.newPage();
		const errors = [];
		page.on('pageerror', (e) => errors.push(e.message));
		try {
			await page.route('**/preview/mock.js', (route) => route.fulfill({
				contentType: 'text/javascript',
				body: mock + '\n(' + ((s) => {
					Object.assign(window.FurinaPreview.provider, {
						interfaces: async () => [
							{ interface: 'lan', up: true, proto: s.proto, device: 'br-lan', route: [{ target: '0.0.0.0', mask: 0, nexthop: '192.168.1.1' }] },
							{ interface: 'wan', up: true, proto: 'static', device: 'eth1', route: [{ target: '0.0.0.0', mask: 0, nexthop: '10.0.0.1' }] }
						],
						leases: async () => {
							if (s.leases === 'unavailable') throw new Error('DHCP RPC unavailable');
							return { dhcp_leases: s.leases === 'retained' ? [
								{ hostname: 'lease-only', ipaddr: '192.168.1.30', macaddr: '00:11:32:aa:bb:30', expires: 3600 }
							] : [], dhcp6_leases: [] };
						},
						wireless: async () => ({}),
						hostHints: async () => ({}),
						neighbors: async () => [
							'IP address HW type Flags HW address Mask Device',
							'192.168.1.1 0x1 0x2 00:11:32:aa:bb:01 * br-lan',
							'192.168.1.20 0x1 0x2 00:11:32:aa:bb:20 * br-lan',
							'10.0.0.1 0x1 0x2 00:11:32:aa:bb:91 * eth1',
							'10.0.0.20 0x1 0x2 00:11:32:aa:bb:92 * eth1'
						].join('\n')
					});
				}).toString() + ')(' + JSON.stringify(scenario) + ');'
			}));
			await page.goto(base + '/src/preview/index.html?lang=' + scenario.lang);
			const count = scenario.leases === 'retained' ? '3' : '2';
			await page.waitForFunction((n) => document.querySelector('.fm-devices .fm-tile-val')?.textContent === n, count);
			const zh = scenario.lang === 'zh-Hans';
			const clients = await page.textContent('.fm-devices');
			assert.match(clients, zh ? /已发现设备/ : /Discovered devices/);
			assert.match(clients, zh ? /网关/ : /Gateway/);
			assert.match(clients, zh ? /邻居记录/ : /Neighbor entry/);
			assert.doesNotMatch(clients, /Fixed IP|固定 IP|10\.0\.0\./);
			if (scenario.leases === 'retained') assert.match(clients, /DHCP lease · 1h 0m left/);
			assert.equal(await page.textContent('.fm-devices .fm-tile-val'), count);
			assert.equal(await page.textContent('.fm-devices .fm-tile-sub'), zh ? '本机已知设备' : 'Known to this router');
			assert.equal(await page.getAttribute('.fm-devices .fm-tile-head span[title]', 'title'), zh ? '可能包含离线设备。' : 'May include offline devices.');
			assert.deepEqual(errors, []);
		} finally { await context.close(); }
	}
});

test('device speeds preserve leases, handle missing data and pause when hidden', async () => {
	const mock = fs.readFileSync(path.join(ROOT, 'preview', 'mock.js'), 'utf8');
	const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
	const page = await context.newPage();
	try {
		await page.route('**/preview/mock.js', (route) => route.fulfill({ contentType: 'text/javascript', body: mock + '\n(' + (() => {
			window.trafficReads = 0;
			window.trafficFail = false;
			window.FurinaPreview.provider.deviceTraffic = async () => {
				window.trafficReads++;
				if (window.trafficFail) throw new Error('collector unavailable');
				return { interval: 5, columns: ['mac', 'rx_bytes', 'tx_bytes'], data: [
					['A6:83:E7:2C:91:0F', window.trafficReads * 10240, window.trafficReads * 5120],
					['00:11:22:33:44:99', 99999999, 99999999]
				] };
			};
		}).toString() + ')();' }));
		await page.clock.install();
		await page.goto(base + '/src/preview/index.html?lang=en');
		await dashboardReady(page);
		const phone = page.locator('.fm-devices li').filter({ hasText: 'iPhone-15-Pro' });
		const laptop = page.locator('.fm-devices li').filter({ hasText: 'MacBook-Air' });
		assert.match(await phone.textContent(), /DHCP lease · 10h 33m left/);
		assert.equal(await phone.locator('.fm-device-rates').textContent(), '↓ —↑ —');
		const count = await page.textContent('.fm-devices .fm-tile-val');
		await page.clock.runFor(5100);
		assert.match(await phone.locator('.fm-device-rates').textContent(), /↓ [\d.]+ KB\/s↑ [\d.]+ [KB]+\/s/);
		assert.equal(await laptop.locator('.fm-device-rates').textContent(), '↓ —↑ —');
		assert.equal(await page.textContent('.fm-devices .fm-tile-val'), count, 'historical traffic cannot create devices');
		assert.match(await phone.textContent(), /DHCP lease · 10h 33m left/);
		assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
		await page.screenshot({ path: path.join(SHOTS, 'device-speeds-phone.png'), fullPage: true });
		await page.evaluate(() => {
			Object.defineProperty(document, 'hidden', { configurable: true, value: true });
			document.dispatchEvent(new Event('visibilitychange'));
		});
		const reads = await page.evaluate(() => window.trafficReads);
		await page.clock.runFor(20000);
		assert.equal(await page.evaluate(() => window.trafficReads), reads);
		await page.evaluate(() => {
			Object.defineProperty(document, 'hidden', { configurable: true, value: false });
			document.dispatchEvent(new Event('visibilitychange'));
		});
		await page.clock.runFor(5000);
		assert.equal(await phone.locator('.fm-device-rates').textContent(), '↓ —↑ —', 'resume establishes a fresh baseline');
		await page.clock.runFor(5000);
		assert.match(await phone.locator('.fm-device-rates').textContent(), /KB\/s/);
		await page.evaluate(() => { window.trafficFail = true; });
		await page.clock.runFor(5000);
		assert.equal(await phone.locator('.fm-device-rates').textContent(), '↓ —↑ —');
		assert.match(await page.textContent('.fm-device-rate-note'), /Unavailable/);
		const failedReads = await page.evaluate(() => window.trafficReads);
		await page.clock.runFor(55000);
		assert.equal(await page.evaluate(() => window.trafficReads), failedReads, 'failed sources back off for a minute');
		assert.match(await phone.textContent(), /DHCP lease/);
	} finally { await context.close(); }
});

test('firmware without a traffic collector keeps the device list without misleading zero speeds', async () => {
	const mock = fs.readFileSync(path.join(ROOT, 'preview', 'mock.js'), 'utf8');
	const context = await browser.newContext();
	const page = await context.newPage();
	try {
		await page.route('**/preview/mock.js', (route) => route.fulfill({ contentType: 'text/javascript',
			body: mock + '\nwindow.FurinaPreview.provider.deviceTraffic = async () => { throw new Error("unsupported"); };' }));
		await page.goto(base + '/src/preview/index.html?lang=en');
		await dashboardReady(page);
		assert.equal(await page.locator('.fm-device-rate-note').isVisible(), false);
		assert.equal(await page.locator('.fm-device-rates:visible').count(), 0);
		assert.match(await page.textContent('.fm-devices'), /DHCP lease/);
	} finally { await context.close(); }
});

test('navigation regression page passes at phone width', async () => {
	const { page, context } = await open('/src/tests/navigation.html', { width: 390, height: 844 });
	await page.waitForFunction(() => /^(PASS|FAIL)/.test(document.title));
	const results = await page.textContent('#results');
	assert.match(await page.title(), /^PASS/, results);
	await context.close();
});

for (const lang of ['zh-Hans', 'en']) {
	for (const appearance of ['light', 'dark']) {
		for (const [device, width, height] of [['desktop', 1440, 1000], ['phone', 390, 844]]) {
			test(`preview ${lang} ${appearance} ${device} renders without errors`, async () => {
				const { page, context, errors } = await open(`/src/preview/index.html?lang=${lang}`, { width, height, appearance });
				await dashboardReady(page);
				assert.equal(await page.getAttribute('html', 'data-darkmode'), appearance === 'dark' ? 'true' : 'false');
				if (device === 'phone') {
					await page.locator('.fm-device-list > summary').click();
					const widths = await page.$$eval('.fm-devices .fm-list-main', (els) => els.map((e) => e.getBoundingClientRect().width));
					assert.ok(widths.every((w) => w >= 90), 'lease labels and badges leave room for device names: ' + widths);
				}
				await page.screenshot({ path: path.join(SHOTS, `overview-${lang}-${appearance}-${device}.png`), fullPage: true });
				assert.deepEqual(errors, []);
				await context.close();
			});
		}
	}
}

test('lease avatars decorate new or incrementally populated rows once', async () => {
	const { page, context } = await open('/src/preview/index.html?lang=en');
	try {
		await page.evaluate(() => {
			const table = document.createElement('div');
			table.id = 'status_leases';
			table.innerHTML = '<div class="tr"><div class="td">Existing device</div><div class="td">192.168.1.10</div></div>';
			document.querySelector('#maincontent').append(table);
		});
		await page.locator('#status_leases .fm-host').first().waitFor({ state: 'attached' });
		await page.evaluate(() => {
			const row = document.createElement('div');
			row.className = 'tr';
			row.innerHTML = '<div class="td">New device</div><div class="td"></div>';
			document.querySelector('#status_leases').append(row);
			setTimeout(() => { row.lastElementChild.textContent = '192.168.1.11'; }, 50);
		});
		const newHost = page.locator('#status_leases .tr').last().locator('.fm-host');
		await newHost.waitFor({ state: 'attached' });
		assert.equal(await newHost.count(), 1);
	} finally {
		await context.close();
	}
});

test('dashboard shows merged devices, Wi-Fi details, IPv6, sensors and a traffic picker', async () => {
	const { page, context } = await open('/src/preview/index.html?lang=en');
	await dashboardReady(page);
	const info = await page.evaluate(() => ({
		count: document.querySelector('.fm-devices .fm-tile-val').textContent,
		wifiTags: document.querySelectorAll('.fm-tag-wifi').length,
		nas: [...document.querySelectorAll('.fm-list-title')].some((e) => e.textContent === 'DiskStation'),
		gateway: document.body.textContent.includes('100.64.0.1') && [...document.querySelectorAll('.fm-list .fm-mono')].some((e) => e.textContent === '100.64.0.1'),
		ipv6: !document.querySelector('.fm-ip6').closest('.fm-meta').classList.contains('hidden') && document.querySelector('.fm-ip6').textContent,
		sensors: [...document.querySelectorAll('.fm-kv li')].map((li) => li.firstChild.textContent).filter((t) => t.startsWith('Temperature')),
		tile: document.querySelector('.fm-devices .fm-tile-sub').textContent
	}));
	assert.equal(info.count, '17');
	assert.ok(info.wifiTags >= 3, 'Wi-Fi tags among the first eight devices');
	assert.ok(info.nas, 'static-IP device from ARP named by host hints');
	assert.equal(info.gateway, false, 'upstream gateway is not a LAN device');
	assert.equal(info.ipv6, '240e:3a1:4c2:8f0::1');
	assert.deepEqual(info.sensors, ['Temperature · cpu', 'Temperature · mt7986 phy1']);
	assert.match(info.tile, /^\d+ on Wi-Fi$/);

	/* the traffic picker is a Furina listbox (same control as the language switch), grouped like <optgroup> */
	const picker = '.fm-card.fm-traffic .fm-lb.fm-traffic-select';
	const listed = async () => {
		await page.click(picker);
		await page.waitForSelector('.fm-lb-list.show');
		return page.evaluate(() => {
			const ul = document.querySelector('.fm-lb-list');
			return {
				options: [...ul.querySelectorAll('[role="option"]')].map((li) => li.textContent),
				groups: [...ul.querySelectorAll('.fm-lb-group')].map((li) => li.textContent)
			};
		});
	};
	let list = await listed();
	assert.equal(list.options.length, 10);
	assert.match(list.options[0], /^Auto/);
	assert.deepEqual(list.groups, ['Interfaces', 'Network devices']);
	assert.ok(list.options.includes('LAN (br-lan)') || list.options.some((o) => o.endsWith('(br-lan)')));
	await page.click('.fm-lb-list li[role="option"]:has-text("(br-lan)")');
	assert.equal(await page.evaluate(() => localStorage.getItem('furina.traffic')), 'br-lan');
	assert.match(await page.textContent(picker), /\(br-lan\)$/);
	/* a physical port (e.g. an xPON uplink) is selectable and survives the next refresh */
	list = await listed();
	await page.click('.fm-lb-list li[role="option"] >> text="wan"');
	assert.equal(await page.evaluate(() => localStorage.getItem('furina.traffic')), 'wan');
	assert.equal(await page.textContent(picker), 'wan');
	/* keyboard: Escape closes and returns focus to the trigger */
	await page.focus(picker);
	await page.keyboard.press('ArrowDown');
	await page.waitForSelector('.fm-lb-list.show');
	await page.keyboard.press('Escape');
	assert.equal(await page.$('.fm-lb-list'), null);
	assert.equal(await page.evaluate(() => document.activeElement.classList.contains('fm-traffic-select')), true);
	/* a scroll that leaves the trigger in place (scroll anchoring while cards refresh) keeps the list open;
	   scrolling the page closes it */
	await page.click(picker);
	await page.waitForSelector('.fm-lb-list.show');
	await page.evaluate(() => document.dispatchEvent(new Event('scroll')));
	assert.notEqual(await page.$('.fm-lb-list'), null, 'a scroll that does not move the trigger keeps the list open');
	await page.evaluate(() => window.scrollBy(0, 120));
	await page.waitForFunction(() => !document.querySelector('.fm-lb-list'));
	await context.close();
});

/* every bundled catalogue loads, translates the shell and fits the sidebar */
const CATALOGUES = fs.readdirSync(path.join(ROOT, 'htdocs/luci-static/furina/i18n')).map((f) => f.replace(/\.js$/, ''));
test('bundled catalogues translate the shell and fit the sidebar', async () => {
	assert.ok(CATALOGUES.length >= 12, CATALOGUES.join(','));
	for (const code of CATALOGUES) {
		const lang = { 'zh-cn': 'zh-Hans', 'zh-tw': 'zh-Hant', 'pt-br': 'pt-BR' }[code] || code;
		const { page, context, errors } = await open(`/src/preview/index.html?lang=${lang}`, { width: 1280 });
		await dashboardReady(page);
		const r = await page.evaluate(() => ({
			loaded: Object.keys(window.Furina.I18N || {}).length,
			language: document.querySelector('.fm-lang').title,
			expected: window.Furina.I18N.Language,
			/* segmented labels must not overflow their buttons */
			clipped: [...document.querySelectorAll('.fm-lang .fm-seg-btn')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent),
			navClipped: [...document.querySelectorAll('.fm-nav-label')].filter((l) => l.scrollWidth > l.clientWidth + 1 && getComputedStyle(l).textOverflow !== 'ellipsis').map((l) => l.textContent)
		}));
		assert.ok(r.loaded >= 80, `${code}: catalogue loaded`);
		assert.equal(r.language, r.expected, `${code}: language control translated`);
		assert.deepEqual(r.clipped, [], `${code}: segmented labels fit`);
		assert.deepEqual(r.navClipped, [], `${code}: menu labels fit or ellipsize`);
		assert.deepEqual(errors, [], code);
		if (code === 'de' || code === 'ja')
			await page.screenshot({ path: path.join(SHOTS, `overview-${code}-light-desktop.png`), fullPage: true });
		await context.close();
	}
});

/* plugin adapters (styles/18-plugins.css) against markup copied from luci-app-diskman */
const DISKMAN_FIXTURE = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="/src/htdocs/luci-static/furina/cascade.css">
</head><body data-page="admin-system-diskman-disks"><div id="maincontent">
<table class="table cbi-section-table"><tbody><tr><td>/dev/sda</td><td>2.38 GB</td></tr>
<tr width="100%" style="white-space:nowrap;"><td style="margin:0px; padding:0px; border:0px; white-space:nowrap;" colspan="15">
<div title="sda1 fat16 128.00 MB" style="color:#525F7F; display:inline-block; text-align:center; background-color:#fbbd00; width:8%">sda1 fat16 128.00 MB </div><div title="sda2 squashfs 256.00 MB" style="color:#525F7F; display:inline-block; text-align:center; background-color:#e97c30; width:8.4%">sda2 squashfs 256.00 MB </div><div title="sda3 ext4 2.00 GB" style="color:#525F7F; display:inline-block; text-align:center; background-color:#a0e0a0; width:83.6%">sda3 ext4 2.00 GB </div>
</td></tr></tbody></table></div></body></html>`;

test('DiskMan partition bar stays inside its card on desktop and phone', async () => {
	for (const width of [1280, 390]) {
		const context = await browser.newContext({ viewport: { width, height: 800 } });
		const page = await context.newPage();
		await page.goto(base + '/src/preview/form.html');
		await page.setContent(DISKMAN_FIXTURE, { waitUntil: 'load' });
		const r = await page.evaluate(() => {
			const td = document.querySelector('td[colspan]');
			const segs = [...td.children].map((d) => d.getBoundingClientRect());
			return {
				pageScroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
				inside: segs.every((b) => b.right <= td.getBoundingClientRect().right + 1),
				clipped: [...td.children].every((d) => getComputedStyle(d).textOverflow === 'ellipsis')
			};
		});
		assert.equal(r.pageScroll, 0, `${width}px: no sideways scroll`);
		assert.ok(r.inside, `${width}px: segments fit the row`);
		assert.ok(r.clipped, `${width}px: long labels ellipsize`);
		await context.close();
	}
});

/* Styling fixture for LuCI ui.Dropdown's closed/open DOM states. The menu
   stays inside its table cell, including plugins without .cbi-value-field. */
function tableDropdownFixture(mount, tag, field, appearance) {
	const row = tag === 'table' ? 'tr' : 'div';
	const cell = tag === 'table' ? 'td' : 'div';
	return `<!doctype html><html data-darkmode="${appearance === 'dark'}"><head><meta charset="utf-8">
		<link rel="stylesheet" href="/${mount}/htdocs/luci-static/furina/cascade.css">
		</head><body data-page="admin-system-diskman-disks"><main id="maincontent" style="padding:24px">
		<div class="cbi-section"><${tag} class="table cbi-section-table">
		<${row} class="tr"><${cell} class="td">/dev/nvme0n1p1 · /boot</${cell}></${row}>
		<${row} class="tr"><${cell} class="td${field ? ' cbi-value-field' : ''}">
		<div id="mount-device" class="cbi-dropdown" tabindex="0"><ul>
		<li selected="" placeholder="" display="0" data-value="">-- Please choose --</li>
		<li data-value="/dev/sda1">/dev/sda1</li><li data-value="/dev/sdb1">/dev/sdb1</li>
		</ul><span class="open">▾</span></div>
		</${cell}></${row}></${tag}></div>
		<div class="cbi-section"><h3>Create</h3><div class="cbi-section-node">RAID</div></div>
		</main></body></html>`;
}

test('table dropdown options escape the last row and remain clickable', async () => {
	for (const mount of ['src', 'min']) {
		for (const width of [1280, 390]) {
			for (const appearance of ['light', 'dark']) {
				for (const [tag, field] of [['table', false], ['div', true]]) {
					const label = `${mount} ${width}px ${appearance} ${tag}`;
					const { page, context } = await open('/src/preview/index.html', { width, height: 800, appearance });
					try {
						await page.setContent(tableDropdownFixture(mount, tag, field, appearance), { waitUntil: 'load' });
						const closed = await page.locator('.table').boundingBox();
						await page.locator('#mount-device').evaluate((sb) => {
							const ul = sb.querySelector('ul');
							const preview = ul.cloneNode(true);
							preview.className = 'preview';
							const height = sb.offsetHeight;
							// These are the DOM changes made by LuCI's openDropdown().
							sb.setAttribute('open', '');
							sb.closest('.cbi-value-field')?.classList.add('cbi-dropdown-open');
							ul.className = 'dropdown';
							ul.style.top = height + 'px';
							ul.style.maxHeight = '300px';
							sb.insertBefore(preview, ul);
							ul.addEventListener('click', (event) => { sb.dataset.clicked = event.target.dataset.value; });
						});
						const options = await page.locator('ul.dropdown > li[data-value]:not([placeholder])').evaluateAll((items) => items.map((el) => {
							const rect = el.getBoundingClientRect();
							return {
								value: el.dataset.value,
								belowTable: rect.top > el.closest('.table').getBoundingClientRect().bottom,
								clickable: el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
							};
						}));
						assert.equal(options.length, 2, label);
						for (const option of options) {
							assert.ok(option.belowTable, `${label}: ${option.value} exercises overflow beyond the table`);
							assert.ok(option.clickable, `${label}: ${option.value} must be visible and receive pointer events`);
						}
						await page.locator('ul.dropdown > li[data-value="/dev/sdb1"]').click({ timeout: 2000 });
						assert.equal(await page.locator('#mount-device').getAttribute('data-clicked'), '/dev/sdb1', label);
						if (mount === 'src' && tag === 'table')
							await page.screenshot({ path: path.join(SHOTS, `diskman-dropdown-${appearance}-${width}.png`) });
						await page.locator('#mount-device').evaluate((sb) => {
							sb.querySelector('.preview').remove();
							sb.removeAttribute('open');
							sb.closest('.cbi-value-field')?.classList.remove('cbi-dropdown-open');
							const ul = sb.querySelector('ul');
							ul.className = '';
							ul.removeAttribute('style');
						});
						assert.deepEqual(await page.locator('.table').boundingBox(), closed, `${label}: closing preserves the table layout`);
						assert.equal(await page.locator('.table').evaluate((el) => getComputedStyle(el).overflow), width > 760 ? 'hidden' : 'visible', `${label}: closed table keeps its original clipping`);
					} finally { await context.close(); }
				}
			}
		}
	}
});

test('language switch is a Furina listbox with every bundled language', async () => {
	const { page, context } = await open('/src/preview/index.html?lang=en');
	await page.waitForSelector('.fm-lang .fm-lb');
	assert.equal(await page.$('.fm-lang select'), null, 'no native select');
	assert.equal(await page.textContent('.fm-lang .fm-lb'), 'English');
	await page.click('.fm-lang .fm-lb');
	const list = await page.evaluate(() => {
		const ul = document.querySelector('.fm-lb-list');
		const r = ul.getBoundingClientRect(), t = document.querySelector('.fm-lang .fm-lb').getBoundingClientRect();
		return {
			labels: [...ul.children].map((li) => li.textContent),
			selected: [...ul.querySelectorAll('[aria-selected="true"]')].map((li) => li.textContent),
			expanded: document.querySelector('.fm-lang .fm-lb').getAttribute('aria-expanded'),
			focus: document.activeElement === ul,
			opensUp: r.bottom <= t.top, inView: r.top >= 0 && r.bottom <= innerHeight,
			bg: getComputedStyle(ul).backgroundColor
		};
	});
	assert.deepEqual(list.labels, ['Auto', 'English', 'Deutsch', 'Español', 'Français', 'Italiano', '日本語', '한국어',
		'Português do Brasil', 'Русский', 'Türkçe', 'Tiếng Việt', '简体中文', '繁體中文']);
	assert.deepEqual(list.selected, ['English']);
	assert.equal(list.expanded, 'true');
	assert.ok(list.focus, 'the list takes focus');
	assert.ok(list.opensUp && list.inView, 'opens above the footer trigger, inside the window');
	await Promise.all([page.waitForURL(/lang=zh-Hant/), page.click('.fm-lb-list li:has-text("繁體中文")')]);
	await page.waitForSelector('.fm-dash');
	assert.equal(await page.textContent('.fm-card.fm-traffic h3'), await page.evaluate(() => window.Furina.I18N['Live Traffic']));
	assert.equal(await page.textContent('.fm-lang .fm-lb'), '繁體中文');
	await context.close();
});

test('language listbox: keyboard, type-ahead and dismissal', async () => {
	const { page, context } = await open('/src/preview/index.html?lang=en');
	await page.waitForSelector('.fm-lang .fm-lb');
	await page.focus('.fm-lang .fm-lb');
	await page.keyboard.press('ArrowDown');
	const activeText = () => page.evaluate(() => document.querySelector('.fm-lb-list li.active').textContent);
	assert.equal(await activeText(), 'English', 'opens on the current language');
	assert.equal(await page.evaluate(() => document.querySelector('.fm-lb-list').getAttribute('aria-activedescendant') === document.querySelector('.fm-lb-list li.active').id), true);
	await page.keyboard.press('End');
	assert.equal(await activeText(), '繁體中文');
	await page.waitForTimeout(150);
	assert.notEqual(await page.$('.fm-lb-list'), null, 'scrolling inside the list keeps it open');
	await page.keyboard.press('Home');
	assert.equal(await activeText(), 'Auto');
	await page.keyboard.type('fr');
	assert.equal(await activeText(), 'Français', 'type-ahead');
	await page.keyboard.press('Escape');
	assert.equal(await page.$('.fm-lb-list'), null, 'Escape closes');
	assert.equal(await page.evaluate(() => document.activeElement.classList.contains('fm-lb')), true, 'focus returns to the trigger');
	assert.equal(new URL(page.url()).searchParams.get('lang'), 'en', 'nothing chosen yet');
	await page.click('.fm-lang .fm-lb');
	await page.mouse.click(700, 400);
	assert.equal(await page.$('.fm-lb-list'), null, 'an outside click closes');
	await page.focus('.fm-lang .fm-lb');
	await page.keyboard.press('Enter');
	await page.keyboard.press('ArrowDown');
	await Promise.all([page.waitForURL(/lang=de/), page.keyboard.press('Enter')]);
	await context.close();
});

test('language listbox opens beside the collapsed rail and returns focus to it', async () => {
	const { page, context } = await open('/src/preview/index.html?lang=en', { storage: { 'furina.collapsed': '1' } });
	await page.waitForSelector('.fm-lang-mini');
	await page.click('.fm-lang-mini');
	const r = await page.evaluate(() => {
		const ul = document.querySelector('.fm-lb-list').getBoundingClientRect();
		return { left: ul.left, rail: document.getElementById('fm-sidebar').getBoundingClientRect().right, bottom: ul.bottom, h: innerHeight };
	});
	assert.ok(r.left >= r.rail, 'beside the rail');
	assert.ok(r.bottom <= r.h, 'inside the window');
	await page.keyboard.press('Escape');
	assert.equal(await page.evaluate(() => document.activeElement.classList.contains('fm-lang-mini')), true);
	await page.click('.fm-lang-mini');
	await page.click('.fm-lang-mini');
	assert.equal(await page.$('.fm-lb-list'), null, 'the rail button toggles');
	await context.close();
});

test('the toolbar appearance button cycles all three modes by keyboard', async () => {
	const { page, context } = await open('/src/preview/index.html?lang=en');
	const button = page.locator('#fm-appearance .fm-theme-cycle');
	await button.focus();
	for (const mode of ['dark', 'auto', 'light']) {
		await button.press('Enter');
		assert.equal(await page.getAttribute('html', 'data-appearance'), mode);
	}
	assert.equal(await page.locator('.fm-page-refresh').count(), 1);
	await context.close();
});

test('collapsed rail: keyboard opens and leaves the sub-menu, touch taps toggle it', async () => {
	const storage = { 'furina.collapsed': '1', 'furina.mode': 'pro' };
	let { page, context } = await open('/src/preview/index.html?lang=en', { storage });
	await page.waitForSelector('.fm-nav-head');
	await page.focus('.fm-nav-head');
	await page.keyboard.press('Enter');
	assert.equal(await page.evaluate(() => document.activeElement.closest('.fm-fly') !== null), true, 'focus moved into the flyout');
	await page.keyboard.press('Escape');
	assert.equal(await page.evaluate(() => document.activeElement.classList.contains('fm-nav-head')), true);
	assert.equal(await page.$eval('.fm-fly', (f) => f.classList.contains('show')), false);
	await context.close();

	({ page, context } = await open('/src/preview/index.html?lang=en', { storage, touch: true }));
	await page.waitForSelector('.fm-nav-head');
	const before = page.url();
	await page.tap('.fm-nav-head');
	assert.equal(await page.$eval('.fm-fly', (f) => f.classList.contains('show')), true, 'tap shows the sub-menu');
	assert.equal(page.url(), before, 'tap does not navigate');
	await page.tap('.fm-hero');
	assert.equal(await page.$eval('.fm-fly', (f) => f.classList.contains('show')), false, 'tapping elsewhere closes it');
	await context.close();
});

test('phone drawer traps the page behind it and restores focus', async () => {
	const { page, context } = await open('/src/preview/index.html?lang=en', { width: 390, height: 844 });
	await page.waitForSelector('.fm-nav a');
	assert.equal(await page.$eval('#fm-sidebar', (e) => e.hasAttribute('inert')), true);
	await page.click('#fm-burger');
	assert.equal(await page.getAttribute('#fm-burger', 'aria-expanded'), 'true');
	assert.equal(await page.$eval('.fm-main', (e) => e.hasAttribute('inert')), true);
	assert.equal(await page.evaluate(() => document.activeElement.closest('#fm-sidebar') !== null), true);
	await page.keyboard.press('Escape');
	assert.equal(await page.evaluate(() => document.activeElement.id), 'fm-burger');
	assert.equal(await page.$eval('.fm-main', (e) => e.hasAttribute('inert')), false);
	await context.close();
});

async function styleSnapshot(url, width) {
	const { page, context, errors } = await open(url, { width, height: 900 });
	if (url.includes('index.html')) await dashboardReady(page);
	else await page.waitForSelector('.fm-login-card');
	await page.waitForTimeout(300);
	const props = ['display', 'position', 'color', 'background-color', 'background-image', 'font-size', 'font-weight', 'line-height',
		'padding-top', 'padding-left', 'margin-top', 'margin-left', 'border-top-width', 'border-top-color', 'border-top-left-radius',
		'gap', 'opacity', 'visibility', 'box-shadow', 'backdrop-filter', 'grid-template-columns', 'flex-direction', 'transform', 'text-decoration-line'];
	const snapshot = await page.evaluate((list) => [...document.querySelectorAll('body *:not(svg *)')]
		.filter((el) => !el.closest('.fm-chart, .fm-spark, .fm-ring'))
		.map((el) => { const cs = getComputedStyle(el); return el.tagName + '.' + el.className + ' ' + list.map((p) => cs.getPropertyValue(p)).join('|'); }), props);
	await context.close();
	return { snapshot, errors };
}

for (const [name, url, width] of [['overview', 'preview/index.html?lang=en', 1440], ['overview phone', 'preview/index.html?lang=en', 390], ['login', 'preview/login.html?lang=en', 1280]]) {
	test(`minified build computes the same styles: ${name}`, async () => {
		const src = await styleSnapshot('/src/' + url, width);
		const min = await styleSnapshot('/min/' + url, width);
		assert.deepEqual(min.errors, []);
		assert.equal(min.snapshot.length, src.snapshot.length);
		const diff = src.snapshot.map((line, i) => line === min.snapshot[i] ? null : line + '\n  ≠ ' + min.snapshot[i]).filter(Boolean);
		assert.deepEqual(diff.slice(0, 5), []);
	});
}
