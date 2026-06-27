const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const distAssets = path.join(__dirname, 'dist/assets');
const phpAssets = path.join(__dirname, 'php_project/assets');

// Clear php_project/assets
if (fs.existsSync(phpAssets)) {
    fs.rmSync(phpAssets, { recursive: true, force: true });
}
fs.mkdirSync(phpAssets, { recursive: true });

// Copy dist/assets to php_project/assets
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

// Update PHP files
const indexHtmlContent = fs.readFileSync(path.join(__dirname, 'dist/index.html'), 'utf-8');
const modifiedHtmlContent = indexHtmlContent
    .replace(/href="\/assets\//g, 'href="./assets/')
    .replace(/src="\/assets\//g, 'src="./assets/');

const phpFiles = ['index.php', 'match.php', 'player.php'];
for (const file of phpFiles) {
    const filePath = path.join(__dirname, 'php_project', file);
    fs.writeFileSync(filePath, modifiedHtmlContent);
}

console.log('PHP project updated.');

// Create zip
const zip = new AdmZip();
zip.addLocalFolder(path.join(__dirname, 'php_project'), 'php_project');
zip.writeZip(path.join(__dirname, 'php_project.zip'));
console.log('php_project.zip created.');
