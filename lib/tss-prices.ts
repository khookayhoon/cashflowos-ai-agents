// Toyota Service Savers (TSS) package prices — Peninsular & East Malaysia (PM & EM), Sales,
// updated as at 1 Nov 2026 (Drive: "2026 TSS Package Price PM & EM 1st Nov 2026 (Sales).pdf").
//   retail  = A  Retail price          price  = B  TSS price (PM & EM)
//   saving  = C  Customer savings       maint  = D  Estimated preventive maintenance savings
//   total   = E  Total estimated savings (C + D)
//   comm    = F  Sales Advisor commission per package
// Update this table when Toyota sends a new price list.

export type TssYears = 3 | 5
export type TssPrice = { years: TssYears; pkg: string; codes: string[]; retail: number; price: number; saving: number; maint: number; total: number; comm: number }
export const TSS_PRICE_DATE = '2026-11-01'

const VIOS = ['NGC102R-EEXHKE1D', 'NGC102R-EEXMKE1C']
const VIOS_HEV = ['NYC100R-EEXHBE1E', 'NYC100R-EEXGBE1F']
const YARIS = ['NSP151R-BHXGKE2D', 'NSP151R-BHXRKE2C']
const COROLLA = ['ZRE211R-GEXEKECY', 'ZRE211R-GEXXKECZ']
const HILUX_A = ['GUN126R-DETHXEQ6', 'GUN126R-DETHXEQ5', 'GUN125R-DETHXEQ4', 'GUN125R-DETSXEQ3']
const HILUX_M = ['GUN125R-BEFLXEQ1', 'GUN125R-DEFSXEQ2']
const CC = ['ZSG10R-JHXEKE3A']
const CC_HEV = ['ZVG10R-JHXEBE3B', 'ZVG10R-JHXRBE3D']

const row = (years: TssYears, pkg: string, codes: string[], retail: number, price: number, saving: number, maint: number, total: number, comm: number): TssPrice =>
  ({ years, pkg, codes, retail, price, saving, maint, total, comm })

export const TSS_PRICES: TssPrice[] = [
  // ── 5 years ──
  row(5, 'TSS5 Vios FMC', VIOS, 4505, 3990, 515, 1019, 1535, 200),
  row(5, 'TSS5 Vios HEV', VIOS_HEV, 4517, 3990, 527, 1019, 1546, 200),
  row(5, 'TSS5 Vios FMC Fully Syn', VIOS, 4835, 4350, 485, 1019, 1505, 200),
  row(5, 'TSS5 Vios HEV Fully Syn', VIOS_HEV, 4847, 4350, 497, 1019, 1516, 200),
  row(5, 'TSS5 Yaris', YARIS, 4930, 4390, 540, 885, 1425, 220),
  row(5, 'TSS5 Yaris Cross', ['NGC200R-EHXHKE4A'], 4505, 3990, 515, 1019, 1535, 200),
  row(5, 'TSS5 Yaris Cross', ['NYC200R-EHXHBE4B'], 4517, 3990, 527, 1019, 1546, 200),
  row(5, 'TSS5 Corolla', COROLLA, 5009, 4550, 459, 1154, 1613, 220),
  row(5, 'TSS5 Hilux (A)', HILUX_A, 8434, 7390, 1044, 985, 2029, 370),
  row(5, 'TSS5 Hilux (S/C or M)', HILUX_M, 8646, 7590, 1056, 902, 1958, 370),
  row(5, 'TSS5 Camry BMC', ['AXVA80R-JEZVBTHG'], 6133, 5550, 583, 1328, 1910, 270),
  row(5, 'TSS5 Camry HEV Fully Syn', ['AXVH80R-JEXVBTHH'], 6109, 5550, 559, 1278, 1837, 270),
  row(5, 'TSS5 Corolla Cross MC', CC, 4920, 4450, 470, 1262, 1733, 220),
  row(5, 'TSS5 Corolla Cross HEV MC', CC_HEV, 4834, 4450, 384, 862, 1246, 220),
  row(5, 'TSS5 Corolla Cross MC Fully Syn', CC, 5250, 4790, 460, 862, 1322, 220),
  row(5, 'TSS5 Corolla Cross HEV MC Fully Syn', CC_HEV, 5164, 4790, 374, 862, 1236, 220),
  row(5, 'TSS5 Veloz', ['W151RE-LBQFMHK'], 4105, 3690, 415, 982, 1397, 185),
  row(5, 'TSS5 Zenix', ['MAGA10R-BRXHBEMC'], 5043, 4450, 593, 1176, 1769, 220),
  row(5, 'TSS5 Zenix HEV', ['MAGH10R-BPXHBEMD'], 5083, 4450, 633, 1119, 1752, 220),
  // ── 3 years ──
  row(3, 'TSS3 Vios FMC', VIOS, 2760, 2590, 170, 521, 691, 130),
  row(3, 'TSS3 Vios HEV FMC', VIOS_HEV, 2766, 2590, 176, 521, 697, 130),
  row(3, 'TSS3 Vios FMC Fully Syn', VIOS, 2970, 2850, 120, 521, 641, 130),
  row(3, 'TSS3 Vios HEV FMC Fully Syn', VIOS_HEV, 2976, 2850, 126, 521, 647, 130),
  row(3, 'TSS3 Yaris', YARIS, 3098, 2890, 208, 445, 653, 145),
  row(3, 'TSS3 Yaris Cross', ['NGC200R-EHXHKE4A'], 2760, 2590, 170, 521, 691, 130),
  row(3, 'TSS3 Yaris Cross', ['NYC200R-EHXHBE4B'], 2766, 2590, 176, 521, 697, 130),
  row(3, 'TSS3 Corolla', COROLLA, 3049, 2890, 159, 531, 690.42, 145),
  row(3, 'TSS3 Hilux (M/A)', HILUX_A, 5219, 4850, 369, 516, 885, 240),
  row(3, 'TSS3 Hilux (S/C or M)', HILUX_M, 5325, 4850, 475, 492, 967, 240),
  row(3, 'TSS3 Camry BMC', ['AXVA80R-JEZVBTHG'], 3756, 3590, 166, 587, 753, 180),
  row(3, 'TSS3 Camry HEV Fully Syn', ['AXVH80R-JEXVBTHH'], 3744, 3590, 154, 546, 700, 180),
  row(3, 'TSS3 Corolla Cross MC', CC, 2996, 2850, 146, 608, 754, 140),
  row(3, 'TSS3 Corolla Cross HEV MC', CC_HEV, 2953, 2850, 103, 376, 479, 140),
  row(3, 'TSS3 Corolla Cross MC Fully Syn', CC, 3206, 3090, 116, 608, 723, 140),
  row(3, 'TSS3 Corolla Cross HEV MC Fully Syn', CC_HEV, 3163, 3090, 73, 376, 449, 140),
  row(3, 'TSS3 Veloz', ['W151RE-LBQFMHK'], 2510, 2390, 120, 479, 599, 120),
  row(3, 'TSS3 Zenix', ['MAGA10R-BRXHBEMC'], 3095, 2950, 145, 504, 649, 145),
  row(3, 'TSS3 Zenix HEV', ['MAGH10R-BPXHBEMD'], 3115, 2950, 165, 452, 617, 145),
]

const norm = (c: string | null | undefined) => String(c ?? '').replace(/\s+/g, '').toUpperCase()
const family = (c: string | null | undefined) => norm(c).split('-')[0] // e.g. ZSG10R

/** Packages that fit a car: exact model code first, else the same model family (e.g. older ZSG10R codes). */
export function tssFor(modelCode: string | null | undefined): TssPrice[] {
  const c = norm(modelCode)
  if (!c) return []
  const exact = TSS_PRICES.filter(p => p.codes.some(x => c.startsWith(x) || x.startsWith(c)))
  if (exact.length) return exact
  const f = family(c)
  return TSS_PRICES.filter(p => p.codes.some(x => family(x) === f))
}

/** The standard (non Fully Syn) 3- and 5-year package for a car — what the SA offers first. */
export function tssOffer(modelCode: string | null | undefined): { y3: TssPrice | null; y5: TssPrice | null } {
  const all = tssFor(modelCode).filter(p => !/fully syn/i.test(p.pkg) || /camry hev/i.test(p.pkg))
  return { y3: all.find(p => p.years === 3) ?? null, y5: all.find(p => p.years === 5) ?? null }
}

/** Match a sold package (model code, amount paid, validity) to the price list → term + SA commission. */
export function tssMatch(modelCode: string | null | undefined, amount: number | null | undefined, validFrom?: string | null, validTill?: string | null): TssPrice | null {
  const fits = tssFor(modelCode)
  if (!fits.length) return null
  const span = validFrom && validTill ? (Date.parse(validTill) - Date.parse(validFrom)) / (365.25 * 86400_000) : null
  const years: TssYears | null = span == null ? null : span > 4 ? 5 : span > 2.5 ? 3 : null
  const amt = Number(amount ?? 0)
  return (
    fits.find(p => amt && Math.abs(p.price - amt) < 1 && (!years || p.years === years)) ??
    fits.find(p => amt && Math.abs(p.price - amt) < 1) ??
    (years ? fits.filter(p => p.years === years).sort((a, b) => Math.abs(a.price - amt) - Math.abs(b.price - amt))[0] : null) ??
    null
  )
}
