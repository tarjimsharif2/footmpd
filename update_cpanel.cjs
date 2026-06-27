const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const distAssets = path.join(__dirname, 'dist/assets');
const phpAssets = path.join(__dirname, 'cpanel_ready/assets');

// Clear cpanel_ready/assets
if (fs.existsSync(phpAssets)) {
    fs.rmSync(phpAssets, { recursive: true, force: true });
}
fs.mkdirSync(phpAssets, { recursive: true });

// Copy dist/assets to cpanel_ready/assets
const files = fs.readdirSync(distAssets);
let cssFile = '';
let jsFile = '';

for (const file of files) {
    fs.copyFileSync(path.join(distAssets, file), path.join(phpAssets, file));
    if (file.endsWith('.css') && file.startsWith('index-')) {
        cssFile = file;
    }
    if (file.endsWith('.js') && file.startsWith('index-')) {
        jsFile = file;
    }
}

// Update HTML/PHP files
const indexHtmlContent = fs.readFileSync(path.join(__dirname, 'dist/index.html'), 'utf-8');
const modifiedHtmlContent = indexHtmlContent
    .replace(/href="\/assets\//g, 'href="/assets/')
    .replace(/src="\/assets\//g, 'src="/assets/');

const phpFiles = ['index.html']; // cpanel_ready usually uses index.html not php
for (const file of phpFiles) {
    const filePath = path.join(__dirname, 'cpanel_ready', file);
    fs.writeFileSync(filePath, modifiedHtmlContent);
}

// Update cpanel_ready_script index.html as well
const modifiedHtmlContentRelative = indexHtmlContent
    .replace(/href="\/assets\//g, 'href="./assets/')
    .replace(/src="\/assets\//g, 'src="./assets/');

const phpFiles2 = ['index.html'];
for (const file of phpFiles2) {
    const filePath = path.join(__dirname, 'cpanel_ready_script', file);
    fs.writeFileSync(filePath, modifiedHtmlContentRelative);
}

// clear and copy assets for cpanel_ready_script
const scriptAssets = path.join(__dirname, 'cpanel_ready_script/assets');
if (fs.existsSync(scriptAssets)) {
    fs.rmSync(scriptAssets, { recursive: true, force: true });
}
fs.mkdirSync(scriptAssets, { recursive: true });
for (const file of files) {
    fs.copyFileSync(path.join(distAssets, file), path.join(scriptAssets, file));
}

// copy api.php from php_project to cpanel_ready and cpanel_ready_script since they share the same scraper logic (maybe)
fs.copyFileSync(path.join(__dirname, 'php_project/api.php'), path.join(__dirname, 'cpanel_ready/api.php'));
fs.copyFileSync(path.join(__dirname, 'php_project/api.php'), path.join(__dirname, 'cpanel_ready_script/api.php'));


console.log('cpanel_ready project updated.');

// Create zip
const zip = new AdmZip();
zip.addLocalFolder(path.join(__dirname, 'cpanel_ready'), 'cpanel_ready');
zip.writeZip(path.join(__dirname, 'cpanel_ready.zip'));
console.log('cpanel_ready.zip created.');
