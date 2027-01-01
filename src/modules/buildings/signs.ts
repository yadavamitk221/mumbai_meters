// One atlas for every shop sign and building name plate. All shop names are made up.
import * as THREE from 'three';
import type { Building } from '../../core/types';

export interface SignAtlas {
  texture: THREE.CanvasTexture;
  /** number of different shop signs */
  shops: number;
  /** uv rect [u0, v0, u1, v1] of shop sign i */
  shopUV(i: number, out: number[]): number[];
  /** uv rect of a building's name plate, or null when it has none */
  nameUV(id: number, out: number[]): number[] | null;
  /** width / height of the name plate text for building id (for sizing the plate) */
  nameAspect: number;
}

const HI_A = ['श्री गणेश', 'न्यू बॉम्बे', 'शांति', 'लक्ष्मी', 'जय हिंद', 'सागर', 'रॉयल', 'अम्बिका', 'महावीर', 'कृष्णा', 'दीपक', 'सिटी', 'नेशनल', 'आनंद', 'गोल्डन', 'मॉडर्न', 'सनराइज', 'पूजा', 'राज', 'विजय', 'प्रकाश', 'भारत', 'साई', 'अमर', 'नवरंग', 'गीता', 'मयूर', 'रूपम', 'सुप्रीम', 'जनता', 'आशा', 'किरण'];
const EN_A = ['Shree Ganesh', 'New Bombay', 'Shanti', 'Laxmi', 'Jai Hind', 'Sagar', 'Royal', 'Ambika', 'Mahavir', 'Krishna', 'Deepak', 'City', 'National', 'Anand', 'Golden', 'Modern', 'Sunrise', 'Pooja', 'Raj', 'Vijay', 'Prakash', 'Bharat', 'Sai', 'Amar', 'Navrang', 'Geeta', 'Mayur', 'Roopam', 'Supreme', 'Janata', 'Asha', 'Kiran'];
const HI_B = ['स्टोर्स', 'मेडिकल', 'ज्वेलर्स', 'टेलर्स', 'स्वीट्स', 'इलेक्ट्रॉनिक्स', 'हार्डवेयर', 'बुक डेपो', 'जनरल स्टोर्स', 'टी हाउस', 'भोजनालय', 'फोटो स्टूडियो', 'वॉच कंपनी', 'साड़ी सेंटर', 'ऑप्टिशियन', 'ट्रेडर्स', 'पान भंडार', 'लंच होम', 'किराना', 'फुटवेयर', 'कटलरी', 'स्टेशनरी', 'ड्राई क्लीनर्स', 'ज्यूस सेंटर'];
const EN_B = ['Stores', 'Medical', 'Jewellers', 'Tailors', 'Sweets', 'Electronics', 'Hardware', 'Book Depot', 'General Stores', 'Tea House', 'Bhojanalaya', 'Photo Studio', 'Watch Co.', 'Saree Centre', 'Opticians', 'Traders', 'Paan Bhandar', 'Lunch Home', 'Kirana', 'Footwear', 'Cutlery', 'Stationery', 'Dry Cleaners', 'Juice Centre'];

// background, main text, secondary text
const SCHEMES: [string, string, string][] = [
  ['#8c2a22', '#f3ead0', '#f0c84a'], ['#1d4a78', '#f1efe6', '#f3d35a'], ['#d9b42c', '#7a1c14', '#1c1c1c'], ['#ece6d4', '#1f3f7a', '#a32a20'],
  ['#25613f', '#f2edd8', '#f0d050'], ['#1b1b1d', '#d9b352', '#e8e2d0'], ['#e6dcc0', '#6a1f1a', '#1f3a2a'], ['#c25a1e', '#fbf3dc', '#2a1a10'],
  ['#3a6f8f', '#ffffff', '#ffe27a'], ['#f2f0ea', '#b3261e', '#222222'], ['#5a2a5e', '#f0e6c8', '#e0b84a'], ['#2f4f3a', '#e8d9a0', '#ffffff'],
];

const DEV = `'Noto Sans Devanagari', 'Nirmala UI', 'Kohinoor Devanagari', 'Mangal', 'Lohit Devanagari', sans-serif`;
const LAT = [`'Arial Black', 'Impact', 'Helvetica Neue', Arial, sans-serif`, `Georgia, 'Times New Roman', serif`, `'Trebuchet MS', Verdana, Arial, sans-serif`, `'Arial Narrow', Arial, sans-serif`];
const DECO_FONT = `'Futura', 'Century Gothic', 'Gill Sans', 'Trebuchet MS', 'DejaVu Sans', sans-serif`;

const BAD = /bank|hotel|cafe|café|restaurant|assurance|insurance|\bltd|limited|pvt|airlines|air india|oberoi|trident|\btaj\b|intercontinental|\bbar\b|wine|store|shop|mall|cinema|adlabs|dairy|school|college|academy|hospital|police|office|department|railway|station|gate|church|temple|mosque|masjid|synagogue|agiary|club|ymca|ywca|lic\b|government|court\b.*\bhigh|institute|university|library|museum|gallery|centre|center|organization|headquarters/i;

export function wantsName(b: Building): boolean {
  if (!b.name || b.landmark || b.use || b.kind === 'hotel' || b.name.length > 24 || b.name.length < 4) return false;
  return !BAD.test(b.name);
}

export function buildSignAtlas(buildings: Building[], rnd: () => number, anisotropy: number): SignAtlas {
  const W = 2048, H = 2048, CW = 256, CH = 64, NH = 32;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#777'; c.fillRect(0, 0, W, H);
  const shops = 8 * 16;
  const fit = (text: string, font: (px: number) => string, px: number, maxW: number) => {
    c.font = font(px);
    const w = c.measureText(text).width;
    if (w > maxW) { px = Math.max(8, (px * maxW) / w); c.font = font(px); }
    return px;
  };
  for (let i = 0; i < shops; i++) {
    const x = (i % 8) * CW, y = Math.floor(i / 8) * CH;
    const sch = SCHEMES[(rnd() * SCHEMES.length) | 0];
    const ia = (rnd() * HI_A.length) | 0, ib = (rnd() * HI_B.length) | 0;
    const hi = `${HI_A[ia]} ${HI_B[ib]}`, en = `${EN_A[ia]} ${EN_B[ib]}`.toUpperCase();
    const lat = LAT[(rnd() * LAT.length) | 0];
    c.save();
    c.beginPath(); c.rect(x, y, CW, CH); c.clip();
    c.fillStyle = sch[0]; c.fillRect(x, y, CW, CH);
    const layout = rnd();
    c.textBaseline = 'middle'; c.textAlign = 'center';
    if (rnd() < 0.5) { c.strokeStyle = sch[2]; c.lineWidth = 2; c.strokeRect(x + 4, y + 4, CW - 8, CH - 8); }
    if (layout < 0.4) { // english large, devanagari above
      fit(hi, (p) => `600 ${p}px ${DEV}`, 17, CW - 24); c.fillStyle = sch[2]; c.fillText(hi, x + CW / 2, y + 18);
      fit(en, (p) => `bold ${p}px ${lat}`, 24, CW - 20); c.fillStyle = sch[1]; c.fillText(en, x + CW / 2, y + 43);
    } else if (layout < 0.75) { // devanagari large
      fit(hi, (p) => `bold ${p}px ${DEV}`, 28, CW - 20); c.fillStyle = sch[1]; c.fillText(hi, x + CW / 2, y + 25);
      fit(en, (p) => `bold ${p}px ${lat}`, 13, CW - 30); c.fillStyle = sch[2]; c.fillText(en, x + CW / 2, y + 50);
    } else { // colour block on the left with the devanagari name, english on the right
      c.fillStyle = sch[2]; c.fillRect(x, y, 84, CH);
      fit(HI_A[ia], (p) => `bold ${p}px ${DEV}`, 22, 74); c.fillStyle = sch[0]; c.fillText(HI_A[ia], x + 42, y + 24);
      fit(HI_B[ib], (p) => `600 ${p}px ${DEV}`, 14, 74); c.fillText(HI_B[ib], x + 42, y + 47);
      fit(en, (p) => `bold ${p}px ${lat}`, 21, CW - 100); c.fillStyle = sch[1]; c.fillText(en, x + 84 + (CW - 84) / 2, y + 33);
    }
    // sun fade, grime
    const g = c.createLinearGradient(0, y, 0, y + CH);
    g.addColorStop(0, 'rgba(255,255,255,0.10)'); g.addColorStop(1, 'rgba(40,30,20,0.22)');
    c.fillStyle = g; c.fillRect(x, y, CW, CH);
    for (let k = 0; k < 14; k++) { c.fillStyle = `rgba(30,25,20,${rnd() * 0.12})`; c.fillRect(x + rnd() * CW, y, 1 + rnd() * 3, CH); }
    c.restore();
  }

  // building name plates
  const named = buildings.filter(wantsName).slice(0, 8 * 32);
  const slot = new Map<number, number>();
  named.forEach((b, i) => {
    slot.set(b.id, i);
    const x = (i % 8) * CW, y = 1024 + Math.floor(i / 8) * NH;
    const style = i % 3;
    c.save();
    c.beginPath(); c.rect(x, y, CW, NH); c.clip();
    c.fillStyle = style === 0 ? '#e4dccb' : style === 1 ? '#2a2725' : '#d8d2c4'; c.fillRect(x, y, CW, NH);
    for (let k = 0; k < 40; k++) { c.fillStyle = `rgba(${style === 1 ? '255,255,255' : '60,50,40'},${rnd() * 0.06})`; c.fillRect(x + rnd() * CW, y + rnd() * NH, 2 + rnd() * 20, 1); }
    const text = b.name.toUpperCase().replace(/\s+\d{4}$/, '');
    try { (c as any).letterSpacing = '3px'; } catch { /* older browsers */ }
    fit(text, (p) => `${style === 2 ? 'bold' : '600'} ${p}px ${DECO_FONT}`, 19, CW - 22);
    c.textBaseline = 'middle'; c.textAlign = 'center';
    c.fillStyle = style === 0 ? '#5a1f1a' : style === 1 ? '#c9a95a' : '#2c3a30';
    c.fillText(text, x + CW / 2 + 1, y + NH / 2 + 1);
    try { (c as any).letterSpacing = '0px'; } catch { /* older browsers */ }
    c.strokeStyle = style === 1 ? 'rgba(201,169,90,0.7)' : 'rgba(60,40,30,0.5)'; c.lineWidth = 1.5; c.strokeRect(x + 2.5, y + 2.5, CW - 5, NH - 5);
    c.restore();
  });

  const texture = new THREE.CanvasTexture(cv);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.generateMipmaps = true; texture.minFilter = THREE.LinearMipmapLinearFilter;
  const pad = 0.75;
  return {
    texture, shops, nameAspect: CW / NH,
    shopUV(i, out) {
      const x = (i % 8) * CW, y = Math.floor(i / 8) * CH;
      out[0] = (x + pad) / W; out[1] = 1 - (y + CH - pad) / H; out[2] = (x + CW - pad) / W; out[3] = 1 - (y + pad) / H;
      return out;
    },
    nameUV(id, out) {
      const i = slot.get(id);
      if (i === undefined) return null;
      const x = (i % 8) * CW, y = 1024 + Math.floor(i / 8) * NH;
      out[0] = (x + pad) / W; out[1] = 1 - (y + NH - pad) / H; out[2] = (x + CW - pad) / W; out[3] = 1 - (y + pad) / H;
      return out;
    },
  };
}
