import { writeFileSync } from 'fs';

const sizes = [72, 96, 128, 144, 152, 192, 384, 512];

sizes.forEach(size => {
  const simpleSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <rect width="${size}" height="${size}" rx="${Math.round(size * 0.1875)}" fill="#E11D48"/>
    <text x="${size/2}" y="${size*0.66}" font-family="Arial, sans-serif" font-weight="bold" font-size="${Math.round(size * 0.43)}" fill="white" text-anchor="middle">IPL</text>
  </svg>`;
  writeFileSync(`C:\\Users\\dhruv\\Documents\\CricketManager\\public\\icons\\icon-${size}.png`, simpleSvg);
  console.log(`Created icon-${size}.png`);
});
console.log('Note: These are SVG files named as .png. For production, convert to actual PNG.');