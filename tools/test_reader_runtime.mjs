import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(.:)/, '$1')), '..');
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const pages = JSON.parse(fs.readFileSync(path.join(root, 'content/pages.json'), 'utf8'));
const texts = JSON.parse(fs.readFileSync(path.join(root, 'content/i18n/en-US/texts.json'), 'utf8'));
const audios = JSON.parse(fs.readFileSync(path.join(root, 'content/i18n/en-US/audios.json'), 'utf8'));
const videos = JSON.parse(fs.readFileSync(path.join(root, 'content/i18n/en-US/videos.json'), 'utf8'));
const config = JSON.parse(fs.readFileSync(path.join(root, 'assets/config.json'), 'utf8'));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4' };
const server = http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const target = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
  if (!target.startsWith(`${root}${path.sep}`) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
    response.writeHead(404).end('Not found');
    return;
  }
  response.writeHead(200, { 'Content-Type': types[path.extname(target).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(target).pipe(response);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 1600 } });
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (error) => {
  const detail = `${page.url()}: ${error.stack || error}`;
  pageErrors.push(detail);
  console.log(`PAGE ERROR ${detail}`);
});

const blockBulkMedia = async (route) => {
  const url = route.request().url();
  if (/\.(?:mp3|wav|mp4)(?:[?#]|$)/i.test(url)) await route.abort();
  else await route.continue();
};
await page.route('**/*', blockBulkMedia);

let queueTargets = 0;
let imageOccurrences = 0;
let staticExercises = 0;
let blankOccurrences = 0;
let ownedBlankOccurrences = 0;
let standaloneBlankOccurrences = 0;
for (let index = 0; index < pages.length; index += 1) {
  const entry = pages[index];
  const href = entry.href.split('#', 1)[0];
  if (index % 10 === 0) console.log(`Runtime page ${index + 1}/${pages.length}: ${href}`);
  const response = await page.goto(`http://127.0.0.1:${port}/${href}`, { waitUntil: 'domcontentloaded' });
  assert(response?.ok(), `${href}: navigation failed`);
  try {
    await page.waitForFunction(() => window.ADT_TTS_DEBUG?.queue && getComputedStyle(document.querySelector('#content')).opacity !== '0', null, { timeout: 10000 });
  } catch (error) {
    throw new Error(`${href}: runtime initialization timeout`, { cause: error });
  }
  const result = await page.evaluate(async () => {
    const blankStats = window.ADT_TTS_DEBUG.blanks();
    const dynamicBlankIds = window.ADT_TTS_DEBUG.queue()
      .filter((item) => item.id.startsWith('adt_blank_'))
      .map((item) => item.id);
    const [localizedTexts, localizedAudios] = await Promise.all([
      fetch('./content/i18n/en-US/texts.json').then((response) => response.json()),
      fetch('./content/i18n/en-US/audios.json').then((response) => response.json()),
    ]);
    return ({
    queue: window.ADT_TTS_DEBUG.queue(),
    missingImages: Array.from(document.images).filter((image) => !image.complete || image.naturalWidth === 0).map((image) => image.src),
    screenshotLayers: document.querySelectorAll('.pdf-page-facsimile, img[src*="pdf-pages"], img[src*="_page.png"]').length,
    folio: document.querySelector('.printed-folio')?.textContent.trim(),
    imageCount: document.querySelectorAll('#content img').length,
    mediaSync: Boolean(window.ADT_MEDIA_SYNC),
    staticExercises: document.querySelectorAll('#content section[data-section-type="static_exercise"]').length,
    answerControls: document.querySelectorAll('#content input, #content textarea, #content select, #content button:not(.matrix-audio-button), #content canvas, #content [role="activity"], #content [data-submit-target], #content [data-activity-item]').length,
    answerControlDetails: Array.from(document.querySelectorAll('#content input, #content textarea, #content select, #content button:not(.matrix-audio-button), #content canvas, #content [role="activity"], #content [data-submit-target], #content [data-activity-item]')).map((element) => ({
      tag: element.tagName,
      id: element.id,
      role: element.getAttribute('role'),
      type: element.getAttribute('type'),
      sectionType: element.getAttribute('data-section-type'),
      className: element.className,
    })),
    fadedExercises: Array.from(document.querySelectorAll('#content section[data-section-type="static_exercise"]')).filter((section) => {
      const style = getComputedStyle(section);
      return Number.parseFloat(style.opacity || '1') < 0.99 || (style.filter && style.filter !== 'none');
    }).length,
    blankStats,
    visibleBlankCount: document.querySelectorAll('#content [data-adt-blank="true"]').length,
    dynamicBlankMappingsValid: dynamicBlankIds.every((id) =>
      localizedTexts[id] === 'dash'
      && /adt-dash\.blank-dash-guy-20260912\.mp3/.test(localizedAudios[id] || '')),
    highlightStats: window.ADT_TTS_DEBUG.highlight(),
    });
  });
  const expectedFolio = String(entry.page_number);
  assert((result.folio || (index === 0 ? 'Cover' : '')) === expectedFolio, `${href}: folio mismatch`);
  assert(result.queue.length > 0, `${href}: empty narration queue`);
  assert(result.missingImages.length === 0, `${href}: missing images ${result.missingImages.join(', ')}`);
  assert(result.screenshotLayers === 0, `${href}: full-page screenshot layer found`);
  assert(result.mediaSync, `${href}: media synchronization adapter missing`);
  assert(result.answerControls === 0, `${href}: generated answer controls remain ${JSON.stringify(result.answerControlDetails)}`);
  assert(result.fadedExercises === 0, `${href}: exercise content is faded`);
  assert(result.blankStats.total === result.visibleBlankCount,
    `${href}: blank inventory mismatch ${JSON.stringify(result.blankStats)}`);
  assert(result.blankStats.owned + result.blankStats.standalone === result.blankStats.total,
    `${href}: uncovered blank ${JSON.stringify(result.blankStats)}`);
  assert(result.blankStats.virtualTargets === result.blankStats.standalone,
    `${href}: standalone blank is missing a dash target ${JSON.stringify(result.blankStats)}`);
  assert(result.queue.filter((item) => item.id.startsWith('adt_blank_')).length === result.blankStats.virtualTargets,
    `${href}: dash targets are duplicated or missing`);
  assert(result.dynamicBlankMappingsValid, `${href}: dynamic dash text/audio mapping is invalid`);
  for (const item of result.queue) {
    assert(item.id && !item.id.includes('_ans_'), `${href}: hidden answer target in queue`);
    if (!item.id.startsWith('adt_question_label_') && !item.id.startsWith('adt_blank_')) {
      assert(item.id in texts, `${href}: queue text is unmapped: ${item.id}`);
      assert(item.id in audios, `${href}: queue audio is unmapped: ${item.id}`);
    }
  }
  if (href === 'pg054_sec001.html') {
    assert(result.queue.filter((item) => item.id === 'pg054_im010_seg004_v1_crop1').length === 7, 'page 54 must narrate all seven cars');
  }
  if (href === 'pg074_sec001.html') {
    assert(result.queue.filter((item) => item.id === 'pg074_im016').length >= 4, 'page 74 must narrate repeated sticks individually');
  }
  queueTargets += result.queue.length;
  imageOccurrences += result.imageCount;
  staticExercises += result.staticExercises;
  blankOccurrences += result.blankStats.total;
  ownedBlankOccurrences += result.blankStats.owned;
  standaloneBlankOccurrences += result.blankStats.standalone;
}

assert(config.features.highlight === true, 'Word highlighting is not enabled in book configuration');
assert(blankOccurrences === 934, `Expected 934 learner blanks, got ${blankOccurrences}`);
assert(ownedBlankOccurrences === 634, `Expected 634 sentence-owned blanks, got ${ownedBlankOccurrences}`);
assert(standaloneBlankOccurrences === 300, `Expected 300 standalone blanks, got ${standaloneBlankOccurrences}`);

// Screenshot correction gate: the cover and physical page 15 must stay centred,
// fit the viewport, and keep their navigation and every exercise object visible.
for (const viewport of [{ width: 1280, height: 1600 }, { width: 390, height: 844 }]) {
  await page.setViewportSize(viewport);
  for (const href of ['index.html', 'pg014_sec001.html']) {
    await page.goto(`http://127.0.0.1:${port}/${href}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#content')).opacity !== '0');
    const layout = await page.evaluate(() => {
      const contentRect = document.querySelector('#content').getBoundingClientRect();
      const fixedNavigation = Array.from(document.querySelectorAll('#nav-container *')).find((element) =>
        getComputedStyle(element).position === 'fixed');
      const navigationRect = fixedNavigation?.getBoundingClientRect();
      const rows = Array.from(document.querySelectorAll(
        '#content section[data-section-id="pg014_sec001"] > .overflow-hidden > .grid:not(:first-child)'
      ));
      return {
        horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        sideMargins: [contentRect.left, window.innerWidth - contentRect.right],
        navigationVisible: Boolean(navigationRect
          && navigationRect.width > 0
          && navigationRect.height > 0
          && navigationRect.bottom <= window.innerHeight + 1),
        clippedExerciseImages: rows.flatMap((row) => {
          const cell = row.querySelector(':scope > div:first-of-type');
          if (!cell) return ['missing exercise cell'];
          const bounds = cell.getBoundingClientRect();
          return Array.from(cell.querySelectorAll('img')).filter((image) => {
            const rect = image.getBoundingClientRect();
            return rect.left < bounds.left - 1 || rect.right > bounds.right + 1
              || rect.left < -1 || rect.right > window.innerWidth + 1;
          }).map((image) => image.src);
        }),
      };
    });
    assert(!layout.horizontalOverflow, `${href} ${viewport.width}px: horizontal scrolling remains`);
    assert(Math.abs(layout.sideMargins[0] - layout.sideMargins[1]) <= 2,
      `${href} ${viewport.width}px: content is not centred ${JSON.stringify(layout.sideMargins)}`);
    assert(layout.navigationVisible, `${href} ${viewport.width}px: navigation is not visibly reserved`);
    assert(layout.clippedExerciseImages.length === 0,
      `${href} ${viewport.width}px: exercise images are clipped ${JSON.stringify(layout.clippedExerciseImages)}`);
  }
}
await page.setViewportSize({ width: 1280, height: 1600 });

assert(Object.keys(videos).length === 134, `Expected all 134 page video mappings, got ${Object.keys(videos).length}`);
assert(videos['video-1'] === 'page_0.mp4', `Incorrect front-cover video: ${videos['video-1']}`);
assert(videos['video-134'] === 'page_133.mp4', `Incorrect back-cover video: ${videos['video-134']}`);
for (const filename of [videos['video-1'], videos['video-134']]) {
  assert(fs.existsSync(path.join(root, 'content/i18n/en-US/video', filename)), `Missing cover video file: ${filename}`);
}
for (let index = 0; index < 132; index += 1) {
  const physicalPage = index + 2;
  const filename = videos[`video-${physicalPage}`];
  assert(filename === `page_${index + 1}.mp4`, `Video flow changed at book page ${index + 1}: ${filename}`);
  assert(fs.existsSync(path.join(root, 'content/i18n/en-US/video', filename)), `Missing video file: ${filename}`);
}

await page.goto(`http://127.0.0.1:${port}/pg008_sec001.html`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('section[data-section-type="static_exercise"]');
assert(await page.locator('.adt-static-option').count() >= 10, 'Static source options are missing on page 8');
assert(await page.locator('#content input, #content button:not(.matrix-audio-button), #content textarea, #content select, #content canvas, #content [role="activity"]').count() === 0,
  'Page 8 still contains answering controls');

await page.goto(`http://127.0.0.1:${port}/pg054_sec001.html`, { waitUntil: 'domcontentloaded' });
assert(await page.locator('.adt-answer-space').count() >= 3, 'Printed answer spaces are missing on page 54');
assert(await page.locator('#content input, #content button:not(.matrix-audio-button), #content textarea, #content select, #content canvas, #content [role="activity"]').count() === 0,
  'Page 54 still contains answering controls');

await page.goto(`http://127.0.0.1:${port}/pg024_sec001.html`, { waitUntil: 'domcontentloaded' });
assert(await page.locator('.adt-static-answer-value').filter({ hasText: '6' }).count() === 1,
  'Source-printed example answer 6 is missing on page 24');

await page.goto(`http://127.0.0.1:${port}/qz001.html`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('section[data-section-type="static_exercise"]');
assert(await page.locator('.adt-static-option').count() === 3, 'Static quiz options are missing');
assert(await page.locator('#content input, #content button:not(.matrix-audio-button), #content textarea, #content select, #content canvas, #content [role="activity"], #content [data-submit-target]').count() === 0,
  'Standalone quiz still contains answering controls');

await page.goto(`http://127.0.0.1:${port}/pg131_sec001.html`, { waitUntil: 'domcontentloaded' });
assert(await page.locator('.adt-static-drawing-space').count() === 2, 'Printed drawing spaces are missing on page 131');
assert(await page.locator('#content input, #content button:not(.matrix-audio-button), #content textarea, #content select, #content canvas, #content [role="activity"]').count() === 0,
  'Page 131 still contains drawing or answer controls');

// Screenshot correction gate: glossary vocabulary support and keyboard
// navigation must be directly operable and restore focus when closed.
await page.goto(`http://127.0.0.1:${port}/pg007_sec001.html`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => getComputedStyle(document.querySelector('#content')).opacity !== '0');
await page.getByRole('button', { name: 'Glossary' }).click();
const glossaryDialog = page.getByRole('dialog', { name: 'Glossary', exact: true });
await glossaryDialog.waitFor();
const compareTerm = glossaryDialog.getByRole('button').filter({ hasText: /compare/i }).first();
assert(await compareTerm.count() === 1, 'The page glossary does not expose the matched term compare');
await compareTerm.click();
await page.getByRole('dialog', { name: 'Glossary: compare', exact: true }).waitFor();
assert(await page.getByText('to look at two or more things to see how they are alike or different', { exact: true }).count() === 1,
  'The compare glossary link did not open its exact definition');
await page.keyboard.press('Escape');
await page.waitForFunction(() => document.activeElement?.matches(
  'button[data-dock-trigger][aria-label="Glossary"]'
), null, { timeout: 2000 });
assert(await page.locator('button[data-dock-trigger][aria-label="Glossary"]').evaluate((button) => button === document.activeElement),
  'Closing the glossary did not restore focus to its trigger');

await page.keyboard.press('x');
await page.getByRole('dialog', { name: 'Contents', exact: true }).waitFor();
assert(await page.getByRole('dialog', { name: 'Contents', exact: true }).count() === 1,
  'The X keyboard shortcut did not expose the table of contents');
await page.keyboard.press('Escape');
await page.goto(`http://127.0.0.1:${port}/pg014_sec001.html`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => getComputedStyle(document.querySelector('#content')).opacity !== '0');
await page.setViewportSize({ width: 390, height: 844 });
assert(await page.getByText(/15\s*\/\s*134/).count() >= 1,
  'The current physical page count is not visible on physical page 15 at mobile width');
const mobileDock = await page.evaluate(() => {
  const names = ['Main Menu', 'Previous page', 'Next page', 'Accessibility menu'];
  const controls = Object.fromEntries(names.map((name) => {
    const button = document.querySelector(`button[data-dock-trigger][aria-label="${name}"]`);
    const rect = button?.getBoundingClientRect();
    return [name, rect ? {
      left: rect.left,
      right: rect.right,
      width: rect.width,
      visible: getComputedStyle(button).display !== 'none',
    } : null];
  }));
  return {
    controls,
    horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    accessibilityGridIcon: (() => {
      const button = document.querySelector('button[data-dock-trigger][aria-label="Accessibility menu"]');
      const icon = button?.querySelector(':scope > svg');
      const pseudo = button ? getComputedStyle(button, '::before') : null;
      const width = Number.parseFloat(pseudo?.width || '0');
      const height = Number.parseFloat(pseudo?.height || '0');
      return Boolean(button && icon && getComputedStyle(icon).display === 'none'
        && pseudo?.content !== 'none' && width >= 19 && width <= 20 && height >= 19 && height <= 20);
    })(),
    hiddenDirectTools: ['Glossary', 'Sign language', 'Language'].every((name) => {
      const button = document.querySelector(`button[data-dock-trigger][aria-label="${name}"]`);
      return button && getComputedStyle(button).display === 'none';
    }) && Array.from(document.querySelectorAll('button[data-dock-trigger]'))
      .filter((button) => /text to speech$/i.test(button.getAttribute('aria-label') || ''))
      .every((button) => getComputedStyle(button).display === 'none'),
  };
});
assert(!mobileDock.horizontalOverflow, 'The repaired mobile dock causes horizontal page overflow');
assert(mobileDock.accessibilityGridIcon, 'The mobile Accessibility trigger does not use the reference four-square icon');
for (const [name, rect] of Object.entries(mobileDock.controls)) {
  assert(rect?.visible && rect.left >= 0 && rect.right <= 390 && rect.width >= 44,
    `${name} is not fully visible in the 390-pixel mobile dock: ${JSON.stringify(rect)}`);
}
assert(mobileDock.hiddenDirectTools, 'Mobile tool buttons were not consolidated into the Accessibility menu');

const mobileAccessibilityTrigger = page.locator('button[data-dock-trigger][aria-label="Accessibility menu"]');
await mobileAccessibilityTrigger.click();
const mobileAccessibilityDialog = page.getByRole('dialog', { name: 'Accessibility menu', exact: true });
await mobileAccessibilityDialog.waitFor();
const mobileAccessibilitySheet = await mobileAccessibilityDialog.evaluate((dialog) => {
  const rect = dialog.getBoundingClientRect();
  const grid = dialog.querySelector('.adt-mobile-tool-grid');
  const gridRect = grid?.getBoundingClientRect();
  const settings = dialog.querySelector('[data-adt-mobile-tool="settings"]');
  const settingsRect = settings?.getBoundingClientRect();
  return {
    ariaModal: dialog.getAttribute('aria-modal'),
    rect: { left: rect.left, right: rect.right, bottom: rect.bottom, height: rect.height },
    topBorderRadius: getComputedStyle(dialog).borderTopLeftRadius,
    handleVisible: Boolean(dialog.querySelector('.adt-mobile-sheet-handle')?.getBoundingClientRect().width),
    gridColumns: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length : 0,
    buttonsHaveIcons: Array.from(dialog.querySelectorAll('[data-adt-mobile-tool]'))
      .every((button) => Boolean(button.querySelector('i[aria-hidden="true"]'))),
    settingsCentered: Boolean(gridRect && settingsRect
      && settingsRect.width < gridRect.width * 0.6
      && Math.abs((settingsRect.left + settingsRect.right) / 2 - (gridRect.left + gridRect.right) / 2) < 2),
  };
});
assert(mobileAccessibilitySheet.ariaModal === 'true', 'The mobile Accessibility sheet is not exposed as a modal dialog');
assert(mobileAccessibilitySheet.rect.left <= 1 && mobileAccessibilitySheet.rect.right >= 389
  && Math.abs(mobileAccessibilitySheet.rect.bottom - 844) <= 1,
`The mobile Accessibility sheet is not full-width and bottom-aligned: ${JSON.stringify(mobileAccessibilitySheet.rect)}`);
assert(mobileAccessibilitySheet.rect.height >= 180 && mobileAccessibilitySheet.topBorderRadius !== '0px',
  'The mobile Accessibility sheet does not have the expected raised bottom-sheet geometry');
assert(mobileAccessibilitySheet.handleVisible && mobileAccessibilitySheet.gridColumns === 2,
  'The mobile Accessibility sheet is missing its handle or two-column grid');
assert(mobileAccessibilitySheet.buttonsHaveIcons && mobileAccessibilitySheet.settingsCentered,
  'The mobile Accessibility sheet icons or centred Settings row do not match the reference layout');
for (const name of ['Glossary', 'Text to speech', 'Sign language', 'Language', 'Settings']) {
  assert(await mobileAccessibilityDialog.getByRole('button', { name, exact: true }).count() === 1,
    `The mobile Accessibility menu is missing ${name}`);
}
await mobileAccessibilityDialog.getByRole('button', { name: 'Glossary', exact: true }).click();
await page.getByRole('dialog', { name: 'Glossary', exact: true }).waitFor();
await page.keyboard.press('Escape');
await page.waitForFunction(() => document.activeElement?.matches(
  'button[data-dock-trigger][aria-label="Accessibility menu"]'
), null, { timeout: 2000 });
await page.setViewportSize({ width: 1280, height: 1600 });

await page.unroute('**/*', blockBulkMedia);
for (const [href, filename] of [['index.html', 'page_0.mp4'], ['back_cover.html', 'page_133.mp4']]) {
  await page.goto(`http://127.0.0.1:${port}/${href}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('video', { state: 'attached' });
  await page.waitForFunction(() => {
    const video = window.ADT_MEDIA_SYNC?.video?.();
    return video && video.readyState >= 1 && Number.isFinite(video.duration) && video.duration > 1;
  }, null, { timeout: 10000 });
  const coverVideo = await page.evaluate(() => {
    const video = window.ADT_MEDIA_SYNC.video();
    const rect = video.getBoundingClientRect();
    const style = getComputedStyle(video);
    return {
      source: video.currentSrc || video.src,
      duration: video.duration,
      muted: video.muted,
      visible: style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 100 && rect.height > 100,
    };
  });
  assert(coverVideo.source.endsWith(`/content/i18n/en-US/video/${filename}`),
    `Wrong video loaded on ${href}: ${JSON.stringify(coverVideo)}`);
  assert(coverVideo.muted, `Cover video must not compete with narration audio on ${href}`);
  assert(coverVideo.visible, `Cover video is not visibly rendered on ${href}: ${JSON.stringify(coverVideo)}`);
  await page.waitForSelector('button[aria-label$="text to speech"]');
  await page.locator('button[aria-label$="text to speech"]').click();
  await page.waitForFunction(() => {
    const video = window.ADT_MEDIA_SYNC?.video?.();
    return window.ADT_MEDIA_SYNC?.active() && video && !video.paused && video.currentTime > 0;
  }, null, { timeout: 10000 });
  await page.evaluate(() => window.ADT_MEDIA_SYNC.audio()?.pause());
  await page.waitForFunction(() => {
    const video = window.ADT_MEDIA_SYNC?.video?.();
    return !window.ADT_MEDIA_SYNC?.active() && video?.paused;
  }, null, { timeout: 5000 });
}
await page.goto(`http://127.0.0.1:${port}/pg024_sec001.html`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('video', { state: 'attached' });
await page.waitForSelector('button[aria-label$="text to speech"]');
const preparedHighlight = await page.evaluate(() => ({
  mode: window.localStorage.getItem('wordHighlightMode'),
  visibleWords: window.ADT_TTS_DEBUG.highlight().visibleWords,
}));
assert(preparedHighlight.mode === 'true', `Word highlight preference is not enabled: ${JSON.stringify(preparedHighlight)}`);
assert(preparedHighlight.visibleWords > 0, `Visible words were not prepared: ${JSON.stringify(preparedHighlight)}`);
await page.evaluate(() => {
  window.__adtVisibleHighlightSequence = [];
  const record = () => {
    const active = Array.from(document.querySelectorAll('#content [data-word-index].bg-yellow-300'))
      .find((element) => !element.closest('.adt-reading-queue'));
    if (!active) return;
    const source = active.closest('[data-adt-reading-source]');
    const key = `${source?.getAttribute('data-adt-reading-source')}:${active.getAttribute('data-word-index')}`;
    if (window.__adtVisibleHighlightSequence.at(-1) !== key) window.__adtVisibleHighlightSequence.push(key);
  };
  new MutationObserver(record).observe(document.getElementById('content'), {
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
  });
});
await page.locator('button[aria-label$="text to speech"]').click();
await page.waitForFunction(() => new Set(window.__adtVisibleHighlightSequence || []).size >= 2, null, { timeout: 10000 });
const visibleHighlightSequence = await page.evaluate(() => [...window.__adtVisibleHighlightSequence]);
assert(new Set(visibleHighlightSequence).size >= 2,
  `Highlight did not advance word by word: ${JSON.stringify(visibleHighlightSequence)}`);
await page.waitForFunction(() => {
  const video = window.ADT_MEDIA_SYNC?.video?.();
  return window.ADT_MEDIA_SYNC?.active() && video && !video.paused && video.currentTime > 0;
}, null, { timeout: 10000 });
const syncPlaying = await page.evaluate(() => ({
  active: window.ADT_MEDIA_SYNC?.active() || false,
  videoPaused: window.ADT_MEDIA_SYNC?.video?.()?.paused,
  videoTime: window.ADT_MEDIA_SYNC?.video?.()?.currentTime || 0,
}));
for (let attempt = 0; attempt < 4; attempt += 1) {
  await page.evaluate(() => window.ADT_MEDIA_SYNC.audio()?.pause());
  await page.waitForTimeout(250);
  const settled = await page.evaluate(() =>
    !window.ADT_MEDIA_SYNC?.active() && Boolean(window.ADT_MEDIA_SYNC?.video?.()?.paused));
  if (settled) break;
}
await page.waitForFunction(() => window.ADT_MEDIA_SYNC?.video?.()?.paused, null, { timeout: 5000 });
const syncPaused = await page.evaluate(() => ({
  active: window.ADT_MEDIA_SYNC?.active() || false,
  videoPaused: window.ADT_MEDIA_SYNC?.video?.()?.paused,
}));
assert(syncPlaying.active && syncPlaying.videoPaused === false && syncPlaying.videoTime > 0,
  `Detached runtime audio did not start the page video: ${JSON.stringify(syncPlaying)}`);
assert(syncPaused.active === false && syncPaused.videoPaused === true,
  `Pausing runtime narration did not pause the page video: ${JSON.stringify(syncPaused)}`);
assert(pageErrors.length === 0, `Browser errors: ${pageErrors.join(' | ')}`);

const summary = {
  physicalPages: pages.length,
  queueTargets,
  imageOccurrences,
  videos: Object.keys(videos).length,
  staticExercises,
  interactiveAnswerControls: 0,
  staticExercisePresentation: 'passed',
  screenshotLayoutCorrections: 'passed',
  vocabularyAndGlossarySupport: 'passed',
  keyboardNavigationAccess: 'passed',
  mobileAccessibilityDock: 'passed',
  activityModel: 'source-faithful static exercises; response controls not applicable',
  wordByWordHighlight: 'passed',
  blankOccurrences,
  ownedBlankOccurrences,
  standaloneBlankOccurrences,
  mediaSync: 'passed',
  pageErrors: 0,
};
fs.writeFileSync(path.join(root, 'tmp/runtime-test-final.json'), `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 2));

await browser.close();
await new Promise((resolve) => server.close(resolve));
