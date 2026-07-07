/**
 * Генерация иконок для PwdPie
 * Создаёт PNG иконку программно
 */

const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

const SIZES = [16, 32, 64, 128, 256, 512, 1024];
const ASSETS_DIR = path.join(__dirname, '..', 'assets');

// SVG иконка
const svgIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:#7c3aed"/>
      <stop offset="100%" style="stop-color:#4c1d95"/>
    </linearGradient>
    <linearGradient id="pie" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" style="stop-color:#fbbf24"/>
      <stop offset="100%" style="stop-color:#d97706"/>
    </linearGradient>
    <linearGradient id="crust" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" style="stop-color:#92400e"/>
      <stop offset="100%" style="stop-color:#78350f"/>
    </linearGradient>
  </defs>
  <circle cx="256" cy="256" r="240" fill="url(#bg)"/>
  <ellipse cx="256" cy="320" rx="140" ry="50" fill="url(#crust)"/>
  <path d="M116 280 Q116 200 256 200 Q396 200 396 280 L396 320 Q396 340 256 340 Q116 340 116 320 Z" fill="url(#pie)"/>
  <ellipse cx="256" cy="200" rx="140" ry="50" fill="url(#crust)"/>
  <g stroke="#78350f" stroke-width="8" fill="none" opacity="0.6">
    <path d="M140 200 Q200 240 256 200 Q312 160 372 200"/>
    <path d="M140 200 Q200 160 256 200 Q312 240 372 200"/>
    <line x1="180" y1="160" x2="180" y2="240"/>
    <line x1="256" y1="150" x2="256" y2="250"/>
    <line x1="332" y1="160" x2="332" y2="240"/>
  </g>
  <rect x="206" y="260" width="100" height="80" rx="10" fill="#1e1b4b"/>
  <path d="M226 260 L226 220 Q226 180 256 180 Q286 180 286 220 L286 260" 
        fill="none" stroke="#6366f1" stroke-width="16" stroke-linecap="round"/>
  <circle cx="256" cy="295" r="12" fill="#a78bfa"/>
  <rect x="250" y="295" width="12" height="25" rx="4" fill="#a78bfa"/>
  <ellipse cx="220" cy="170" rx="30" ry="15" fill="white" opacity="0.2"/>
</svg>`;

async function generateIcons() {
  console.log('🥧 Генерация иконок PwdPie...\n');
  
  // Создаём директорию если нет
  if (!fs.existsSync(ASSETS_DIR)) {
    fs.mkdirSync(ASSETS_DIR, { recursive: true });
  }
  
  const svgBuffer = Buffer.from(svgIcon);
  
  // Генерируем PNG разных размеров
  for (const size of SIZES) {
    const outputPath = path.join(ASSETS_DIR, `icon-${size}.png`);
    
    await sharp(svgBuffer)
      .resize(size, size)
      .png()
      .toFile(outputPath);
    
    console.log(`✅ ${outputPath}`);
  }
  
  // Основная иконка 512x512
  const mainIconPath = path.join(ASSETS_DIR, 'icon.png');
  await sharp(svgBuffer)
    .resize(512, 512)
    .png()
    .toFile(mainIconPath);
  
  console.log(`\n✅ Главная иконка: ${mainIconPath}`);
  console.log('\n🎉 Готово!');
}

generateIcons().catch(console.error);

