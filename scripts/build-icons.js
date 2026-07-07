/**
 * Конвертация PNG в .icns (macOS) и .ico (Windows)
 */

const png2icons = require('png2icons');
const fs = require('fs');
const path = require('path');

const ASSETS_DIR = path.join(__dirname, '..', 'assets');
const INPUT_PNG = path.join(ASSETS_DIR, 'icon-1024.png');

async function buildIcons() {
  console.log('🔧 Создание .icns и .ico...\n');
  
  const pngBuffer = fs.readFileSync(INPUT_PNG);
  
  // macOS .icns
  const icns = png2icons.createICNS(pngBuffer, png2icons.BICUBIC2, 0);
  if (icns) {
    fs.writeFileSync(path.join(ASSETS_DIR, 'icon.icns'), icns);
    console.log('✅ icon.icns (macOS)');
  }
  
  // Windows .ico
  const ico = png2icons.createICO(pngBuffer, png2icons.BICUBIC2, 0, true);
  if (ico) {
    fs.writeFileSync(path.join(ASSETS_DIR, 'icon.ico'), ico);
    console.log('✅ icon.ico (Windows)');
  }
  
  console.log('\n🎉 Готово!');
}

buildIcons().catch(console.error);

