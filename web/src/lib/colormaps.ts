// Perceptual colour maps for single-channel images and colour bars. Each map is
// 64 evenly spaced RGB samples (hex), interpolated linearly. Sources: matplotlib
// (viridis family, CC0), Crameri's Scientific colour maps (batlow, vik), CMasher,
// Google Turbo (Apache-2.0), Moreland cool–warm, ColorBrewer RdBu, ImageJ Fire.

export interface ColorMap {
  id: string;
  name: string;
  /** Sequential (low → high) or diverging (centred on a midpoint). */
  kind: 'seq' | 'div';
  source: string;
  hex: string;
}

export const COLORMAPS: ColorMap[] = [
  { id: 'viridis', name: 'Viridis', kind: 'seq', source: 'matplotlib (CC0)', hex: '44015446075a470d6047136548186a481d6f482374482878472d7b46327e453781443b844240864045883e49893d4e8a3a538b38588c365c8d34608d32648e31688e2f6c8e2d708e2c738e2a778e297b8e277f8e26828e24868e238a8d218e8d20928c1f968b1f9a8a1f9e891fa18721a58523a98326ad812ab07f2fb47c35b7793bbb7542be714ac16d52c5695ac86465cb5e6ece5877d15381d34d8bd64695d840a0da39aadc32b5de2bc0df25cae11fd5e21adfe318eae51af4e61efde725' },
  { id: 'magma', name: 'Magma', kind: 'seq', source: 'matplotlib (CC0)', hex: '00000402010903031206051a0a08220e0b2b130d34180f3d1d114722115029115a2f116336106b3d0f71440f764a107952137c59157e5f187f651a806b1d81721f817822817e24828426818b2981912b81982d809e2f7fa5317eab337cb2357bba3878c03a76c73d73cd4071d3436ed9466bdf4a68e44f64e95462ed5a5ff1605df4675cf66e5cf8765cfa7d5efb8560fc8e64fd9668fe9d6cfea571feac76feb47bfebb81fec287feca8dfed194fed89afde0a1fde7a9fceeb0fcf6b8fcfdbf' },
  { id: 'inferno', name: 'Inferno', kind: 'seq', source: 'matplotlib (CC0)', hex: '00000402010a04031207051b0b072410092d150b371b0c41210c4a280b532f0a5b3609613d0965440a684a0c6b510e6c59106e5f136e65156e6c186e721a6e781c6d7f1e6c85216b8c23699225689827669f2a63a52c60ab2f5eb1325ab73557bf3952c43c4eca404acf4446d44842d94d3dde5238e25734e65d2fea632aed6925f06f20f3761bf57d15f78410f98b0bfa9407fb9b06fca309fcaa0ffcb216fbba1ffac228f9c932f7d13df5d949f4e156f2e865f1ef75f3f586f6fa96fcffa4' },
  { id: 'plasma', name: 'Plasma', kind: 'seq', source: 'matplotlib (CC0)', hex: '0d088719068c2206902a059331059738049a3f049c46039f4c02a15302a35901a56001a66600a76c00a87201a87801a88004a88606a68b0aa5910ea39613a19c179ea11b9ba62098ab2494b02991b42e8db83289bd3786c13b82c5407ec9447acd4a76d14e72d5536fd8576bdb5c68de6164e26561e56a5de76f5aea7457ed7953ef7e50f1834cf48849f68d45f79342f99a3efb9f3afca537fdab33fdb130feb72dfebd2afdc328fdca26fcd025fbd724f9dd25f7e425f5eb27f2f227f0f921' },
  { id: 'cividis', name: 'Cividis', kind: 'seq', source: 'Nuñez et al. 2018', hex: '00224e00255400285b002b62002e6a0030700533711235701a386f213b6e273e6e2d416d32436d36466c3b496c3f4c6c444f6c48526c4c556c50576c545a6d575d6d5b606e5e636f62656f656870696b716c6e727071737374757777767a7a787e7d788280798683798a86788e8978928c78958f779992779d9576a19975a59c74a99f73ada272b1a570b6a96fbaac6dbfb06bc3b369c7b767ccba64d0be62d4c15fd9c55cddc858e1cc55e6d051ead34cefd748f3db42f8df3cfde334fee838' },
  { id: 'batlow', name: 'Batlow', kind: 'seq', source: 'Crameri, Scientific colour maps', hex: '011959051f5a08255b0b2b5c0d315d0e365e0f3b5f103f60114360124761134b61154f621752621956621b59621e5d6223606027635f2c665d31695b376b583c6d56426f5248714f4f734c5575485b7745627941687b3e6f7d3a767f377d81348683308e852e95872c9d892ba58b2cad8c2db58e30bd8f34c49138cb923ed29343d9954ae09651e69858eb9a60f09c69f59f74f8a27efaa587fca890fdab9afdaea2fdb1abfdb4b4fdb7bcfdbac4fdbccdfcbfd6fcc3dffbc6e8fbc9f1faccfa' },
  { id: 'ember', name: 'Ember', kind: 'seq', source: 'CMasher', hex: '00000001010102020404040807070e0d0914120c1a180e1f1e11232413282a142c30162f3617333c1836431939491a3b511a3e581a405f1a42651a436c19457319457a18468116468815458f13459510439c0e42a30c40aa0a3db0093ab60b37bd1033c2152fc71b2bcc2227d02923d3301fd7381cda3f18dd4615df4c12e2530ee45a0be66107e86705ea6e03ec7402ed7d01ef8301f08a03f19005f29709f39d0df3a412f3ab16f4b11bf4b820f4bf25f3c529f3cc2ef2d333f2da39f1e13e' },
  { id: 'arctic', name: 'Arctic', kind: 'seq', source: 'CMasher', hex: '00000001010102020305050808090d0c0d1310111914151f1719251b1c2b1e203121243724273d272b432a2f4a2c32512f3659323a60343d6736416e38457639487d3b4c853c508d3d53943d579c3d5ba43c5fac3b64b33868ba356dc03372c43179c6317ec83482c83887c83d8cc84390c94995c94f99c9569dc95da1ca64a5ca6ba9cb72aecc79b2cd80b6ce87bacf90bfd197c3d39fc7d5a6cbd7adcfd9b4d3dbbcd7dec3dce1cbe0e4d2e4e7dae8eae1edeee9f1f2f0f6f6f8fafaffffff' },
  { id: 'turbo', name: 'Turbo', kind: 'seq', source: 'Google (Apache-2.0)', hex: '30123b351e58392a733d358b4040a2424bb54456c74661d6466be34776ee4680f6458afc4294ff3d9efe37a8fa2fb2f427bee920c7df1bd0d518d7ca18dec01ae4b620eaac2aefa135f39443f78752fa7a61fc6c71fe5f80ff538fff499cfe40a9fb39b4f836bef434c8ef34d2e935dbe236e3db38ebd339f1cb3af6c33afaba39fcb136fea732fe9b2dfe9029fc8423f9751df56918f15d13ec530fe7490ce14109da3907d23105ca2a04c12302b71d02ac1701a11201950d018808027a0403' },
  { id: 'fire', name: 'Fire (ImageJ)', kind: 'seq', source: 'ImageJ', hex: '00000000001e00003c00004e01005f0c00701800802400922f00a33b00b14700be5300cc6000d96c00df7700e28300dd8f00d49800c7a000b9a600abab009cb1008db6007fbb0071c10063c70454cd0b46d21438d71e29dc291be2340ce83f04ed4901f35400f95f00fd6900fe7000ff7800ff8000ff8800ff8f00ff9500ff9c00ffa300ffaa00ffb100ffb900ffc000ffc700ffcf04ffd515ffdc29ffe448ffeb67fff285fff8a4fffcc3ffffe1fffff0ffffffffffffffffffffffffffffff' },
  { id: 'gray', name: 'Grays', kind: 'seq', source: '', hex: '0000000404040808080c0c0c1010101414141818181c1c1c2020202424242828282c2c2c3030303434343838383c3c3c4141414545454949494d4d4d5151515555555959595d5d5d6161616565656969696d6d6d7171717575757979797d7d7d8282828686868a8a8a8e8e8e9292929696969a9a9a9e9e9ea2a2a2a6a6a6aaaaaaaeaeaeb2b2b2b6b6b6babababebebec3c3c3c7c7c7cbcbcbcfcfcfd3d3d3d7d7d7dbdbdbdfdfdfe3e3e3e7e7e7ebebebefefeff3f3f3f7f7f7fbfbfbffffff' },
  { id: 'coolwarm', name: 'Cool–warm', kind: 'div', source: 'Moreland', hex: '3b4cc03f53c6445acc4961d24e68d8536edd5875e15d7ce66282ea6788ee6c8ff17295f4779af77da0f982a6fb88abfd8fb1fe94b6ff9abbff9fbfffa5c3feaac7fdafcafcb5cdfabad0f8bfd3f6c4d5f3c9d7f0cdd9ecd2dbe8d6dce4dadce0dfdbd9e3d9d3e7d7ceead4c8edd1c2f0cdbbf2cab5f4c6aff5c1a9f6bda2f7b89cf7b396f7ad90f7a889f6a283f59c7df39475f18d6fee8669ec7f63e9785de57058e26952de614dd95847d55042d0473dcb3e38c53334c0282fba162bb40426' },
  { id: 'rdbu', name: 'Blue–white–red', kind: 'div', source: 'ColorBrewer', hex: '05306109386d0e41791249841752901b5a9c1f63a8246aae2a71b22f79b53480b93a87bd3f8ec04695c4529dc85fa5cd6eaed27bb6d687beda93c6de9dcbe1a7d0e4b1d5e7bbdaeac5dfeccfe4efd5e7f1dbeaf2e1edf3e7f0f4edf2f5f3f5f6f8f4f2f9f0ebf9ebe3fae7dcfbe3d4fcdecdfdd9c4fbd0b9fac8aff8bfa4f7b799f6af8ef4a683f09c7beb9172e6866ae17860dc6e57d7634fd25849cc4c44c6413ec13639bb2a34b61f2eae172aa21328960f278a0b257f082373042167001f' },
  { id: 'vik', name: 'Vik', kind: 'div', source: 'Crameri, Scientific colour maps', hex: '020a270815310e1d3a142442192c4a1e3352223a592742612c496831516f3658773a5f7e3f6685436d8c4874934c7a995283a15989a86190ad6b97b2759fb880a6bd8baec396b6c9a2becfadc6d5b9cedbc6d7e1d2dfe8dee8eeeaf0f4f3f5f6f7f2f0f3eae6eee1dbe9d8d0e4cfc4dec6b9d9bdaed4b4a3cfab99caa28ec59a84c0917abc8970b78166b17a5eab7358a26b529b654d935e498c58448451407c4b3b7444366c3d3163362c5b2f2752272249201c4018173711132f0b0d270408' },
  { id: 'iceburn', name: 'Iceburn', kind: 'div', source: 'CMasher', hex: '94f1f389e8f07ddfed72d6ea67cee85bc5e64fbde443b4e337ace22aa2e11f99e01890df1987dd227dda2d74d3366bc83b63ba3d5bac3d549b3b4d8c39477d364070323a622d3456292d4924273e1e213217192611121b0a0b1104040601010101010107030411080a1c0e1128141732191c3d1d214821255225285d292a682c2c73302c7e342c88392b933f299d4426a64b24ae5221b6591ebd611bc46a18ca7316d17d15d68715db9117e09b1be4a620e8b126ecbc2defc734f2d33cf5de45' },
];

/** Not perceptually uniform: fine for display, flagged in the picker. */
export const RAINBOW = new Set(['turbo', 'fire']);

const tables = new Map<string, Uint8Array>();

/** 256-entry RGB lookup table (768 bytes), optionally reversed. */
export function lut(id: string, reverse = false): Uint8Array {
  const key = id + (reverse ? '-r' : '');
  let t = tables.get(key);
  if (t) return t;
  const m = COLORMAPS.find((c) => c.id === id) ?? COLORMAPS[0];
  const n = m.hex.length / 6;
  const s = new Uint8Array(n * 3);
  for (let i = 0; i < n * 3; i++) s[i] = parseInt(m.hex.slice(i * 2, i * 2 + 2), 16);
  t = new Uint8Array(768);
  for (let i = 0; i < 256; i++) {
    const x = ((reverse ? 255 - i : i) / 255) * (n - 1);
    const a = Math.floor(x), b = Math.min(n - 1, a + 1), f = x - a;
    for (let k = 0; k < 3; k++) t[i * 3 + k] = Math.round(s[a * 3 + k] * (1 - f) + s[b * 3 + k] * f);
  }
  tables.set(key, t);
  return t;
}

/** CSS colour at position 0…1. */
export function colorAt(id: string, x: number, reverse = false): string {
  const t = lut(id, reverse);
  const i = Math.max(0, Math.min(255, Math.round(x * 255)));
  return `#${[t[i * 3], t[i * 3 + 1], t[i * 3 + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Recolour RGBA pixels in place: intensity = brightest of R, G, B (so a green
 * or grey single-channel image maps the same), alpha is kept.
 */
export function applyLut(data: Uint8Array | Uint8ClampedArray, id: string, reverse = false) {
  const t = lut(id, reverse);
  for (let i = 0; i < data.length; i += 4) {
    const v = Math.max(data[i], data[i + 1], data[i + 2]) * 3;
    data[i] = t[v];
    data[i + 1] = t[v + 1];
    data[i + 2] = t[v + 2];
  }
}

/** CSS linear-gradient for pickers. */
export const cssGradient = (id: string, reverse = false) =>
  `linear-gradient(90deg, ${Array.from({ length: 9 }, (_, i) => colorAt(id, i / 8, reverse)).join(', ')})`;

/** Round tick values between lo and hi (about `count` of them). */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / Math.max(1, count - 1);
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  const step = (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toPrecision(12));
  return out;
}
