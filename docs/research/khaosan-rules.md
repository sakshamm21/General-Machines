# Khaosan Road plot: what can be built? Research notes (Step 1)

Compiled 2026-12-04 from primary Thai legal texts. "✅ verified" means read in the primary text.
"⚠️ open" means unresolved and needs a decision or human check.

## 0. Location
- Khaosan Road: แขวงตลาดยอด (Talat Yot), เขตพระนคร (Phra Nakhon), Bangkok. It runs about 410 m between Chakrabongse Rd (W) and Tanao Rd (E), roughly 150 m north of Ratchadamnoen Klang.
- It lies inside **outer Rattanakosin** (between Khlong Lot / old moat and Khlong Rop Krung / Khlong Bang Lamphu).

## 1. Regulatory stack (all layers apply; the strictest rule wins)

| Layer | Instrument | Status |
|---|---|---|
| A. Zoning | กฎกระทรวงให้ใช้บังคับผังเมืองรวมกรุงเทพมหานคร พ.ศ. 2556 (Ministerial Regulation, Bangkok Comprehensive Plan 2013), Royal Gazette vol. 130 part 41 ก, 16 May 2013 | ✅ in force. The 4th-revision draft closed objections on 9 Nov 2026 and is expected to take effect around late 2027, so it is **not** law yet. |
| B. Area ordinance | ข้อบัญญัติ กทม. เรื่อง กำหนดบริเวณห้ามก่อสร้าง ... ภายในบริเวณกรุงรัตนโกสินทร์ชั้นนอก ... แขวงตลาดยอด ... พ.ศ. 2530 (Outer Rattanakosin ordinance, 1987) | ✅ text read. ✅ not in the 2023 repeal list (ข้อบัญญัติ กทม. ยกเลิก... พ.ศ. 2566, RG vol. 140 sp. 68 ง). ⚠️ no amendment found, but a full search wasn't possible because BMA sites block foreign IPs. |
| C. Building control | ข้อบัญญัติ กทม. เรื่อง ควบคุมอาคาร พ.ศ. 2544 (BMA Building Control Ordinance 2001) | ✅ ch. 5 (lines and distances), definitions and parking read |

## 2. Layer A: Comprehensive Plan 2013, conservation zones (light brown, ศ.)

Khaosan is in a ศ (conservation) zone. ⚠️ **ศ.1 or ศ.2 is not yet confirmed**: the zoning map isn't in the Gazette text, and BMA GIS sites are geo-blocked from here.

| | ศ.1 (clause 31) | ศ.2 (clause 32) |
|---|---|---|
| Purpose | conservation + tourism | conservation + commerce/services/tourism |
| Max FAR (all floors of all buildings ÷ site area) | **3 : 1** | **4 : 1** |
| Min OSR (uncovered open space ÷ **total floor area**) | **10 %** | **7.5 %** |
| Permeable/planted | ≥ 50 % of the required open space | same |
| Multi-family residential (อาคารอยู่อาศัยรวม: condo/apartment) | **banned if total floor area > 1,000 m²** | **banned if > 1,000 m²** |
| Hotel | banned if > 50 rooms | banned if > 80 rooms |
| Commercial (พาณิชยกรรม) | banned if > 1,000 m² | banned if > 1,000 m², except up to 2,000 m² on a road with ≥ 16 m ROW |
| Office | banned if > 1,000 m² | banned if > 5,000 m², except up to 10,000 m² on a ≥ 16 m road |
| Signs | > 1 m² or > 10 kg banned | same |
| Also banned (both) | factories, entertainment venues (สถานบริการ), warehouses, markets > 1,000 m², etc. | |

FAR/OSR apply to everything **except detached and semi-detached houses**.

Cross-zone clauses:
- **Clause 36:** a "permitted on a road ≥ X m" exemption requires plot frontage ≥ X m on that road (≥ 12 m for the 10 m and 12 m road classes; for the 16 m class, frontage ≥ 16 m). The road must stay ≥ X m continuously to its connection with another public road, and the plot must be within 200 m (10/12 m roads) or 300 m (16 m roads) of it.
- **Clause 40 (open-space plan ล.2/ล.3):** plots on a public waterway must keep a planted strip of **3 m** if the waterway is < 10 m wide, **6 m** if ≥ 10 m (applies to plots on Khlong Bang Lamphu). Plots on roads listed in the plan's annex: 2 m planted strip from the road line.

## 3. Layer B: Outer Rattanakosin ordinance 1987

Outer Rattanakosin is split into sub-areas 1–10. **Sub-area 1** is bounded NE by Khlong Rop Krung (Bang Lamphu) and Phra Sumen Rd, NW by the Chao Phraya, S by Ratchadamnoen Klang, and SW by Chao Fa Rd. **Khaosan is in sub-area 1** by this description (⚠️ check against the ordinance map).

In sub-areas 1–3 it is forbidden to build or modify (clause 5):
- **buildings taller than 16 m**, measured from the nearest road level or footpath edge to the **highest point** of the building (ridge included)
- **hotels** under the Hotel Act (⚠️ see contradiction below)
- new shophouses/rowhouses (ห้องแถว ตึกแถว), except rebuilding damaged ones to the BMA's prescribed design
- private offices > 300 m²; department stores > 300 m²; restaurants with > 300 m² of seating
- entertainment venues, private theatres, markets, warehouses > 80 m², factories, crematoria, sports venues
- signs > 5 m² (other than street, official, election and business-name signs)

⚠️ **Contradiction:** Khaosan and Phra Athit have many hotels. Possible explanations: (a) the ordinance bans *building or modifying* for hotel use, so pre-1987 buildings and some change-of-use cases fall outside clause 5; (b) small guesthouses (≤ 4 rooms / ≤ 20 guests) aren't "hotels" under the Hotel Act's ministerial regulation (my recollection, not yet verified); (c) non-compliance. **Tool decision:** for a *new building*, treat "hotel" as not permitted in sub-area 1 and show the reason.

## 4. Layer C: BMA Building Control Ordinance 2001

Definitions:
- Building height = vertical distance from road level to the **highest part** of the building (clause 5(7)).
- High-rise (อาคารสูง) = ≥ 23 m, **so it can't occur here** (16 m cap).
- Large building (อาคารขนาดใหญ่) = > 2,000 m², or ≥ 15 m tall **and** > 1,000 m² (flat roof measured to the roof deck; gable or hip roof to the top of the highest wall).

Envelope rules (chapter 5):

| Clause | Rule |
|---|---|
| 49 | Height at any point ≤ **2 × horizontal distance** from that point, perpendicular, to the **opposite edge** of the nearest public road. This is a sloped plane. |
| 50 ¶1 | Road < 6 m wide: set back ≥ **3 m from the road centreline** (all buildings) |
| 50 ¶2 | For buildings > 2 storeys or > 8 m, large buildings, shophouses, commercial and public buildings (**exempt: residential "≤ 3 storeys or ≤ 10 m" and ≤ 1,000 m²**; Thai: สูงไม่เกิน 3 ชั้นหรือไม่เกิน 10 เมตร และพื้นที่ไม่เกิน 1,000 ตารางเมตร): road < 10 m → **6 m from centreline**; 10–20 m → **width/10 from the road edge**; > 20 m → **2 m from the road edge** |
| 51 | Corner plot on roads 3–8 m wide with an angle < 135° → 4 m corner splay |
| 52 | Open space: residential **≥ 30 % of land**; non-residential ≥ 10 % (30 % if it includes housing) |
| 52(6)/53 | Interpretation: buildings **not** on a public road need a 6 m (≤ 3 storeys) or 12 m front open space. Buildings on a public road need > 1/8 of the perimeter facing it, within 20 m. |
| 54 | Openings (windows, doors, vents, balcony edges): ≥ **2 m** from a private boundary up to storey 2 / 9 m; ≥ **3 m** at storey 3+ or above 9 m |
| 55 | Clear space all round: ≥ **1 m** if height ≤ 15 m; ≥ **2 m** if > 15 m |

Parking (clauses 83–84): condo/apartment **with units ≥ 60 m²** → 1 space per unit. Units < 60 m² → no parking requirement. Restaurants ≥ 150 m² of seating, offices ≥ 300 m², shophouses and hotels also trigger parking.

## 5. What this means for the tool (early insight)

For a Khaosan plot the binding constraint changes with building type:
- **Condo/apartment:** usually the **1,000 m² total-floor-area cap** (plan), not FAR or height.
- **Office:** 300 m² (ordinance), far below FAR.
- **Commercial/shop:** 300 m² department-store cap (ordinance) vs 1,000 m² (plan).
- **Detached house:** no FAR/OSR, but 16 m, 30 % open space and setbacks apply.
- **Hotel:** not permitted for new construction (sub-area 1).
- **Height:** 16 m, often further cut by the 2:1 road rule on narrow sois.

Worked example (ศ.1, 800 m² plot, condo): FAR allows 2,400 m², but the use cap allows only **1,000 m²**. Open space must be max(30 % × 800 = 240 m², 10 % × 1,000 = 100 m²) = **240 m²**. Height ≤ 16 m (≤ 15 m keeps the side clearance at 1 m).

Thai land units for display: 1 rai = 1,600 m²; 1 ngan = 400 m²; 1 square wah = 4 m².

## 6. Open items
1. ⚠️ **ศ.1 vs ศ.2 for Khaosan:** needs a look at the official map (BMA city-plan GIS or the Department of Lands LandsMaps app, which is geo-blocked from this environment).
2. ⚠️ Confirm that sub-area 1 covers Khaosan, against the map attached to the 1987 ordinance.
3. ⚠️ Any amendment to the 1987 outer Rattanakosin ordinance.
4. Road right-of-way widths: **estimated in step 2** (see `site-data-and-stack.md`; Khaosan 14.7 m from its OSM area polygon). Legal ROW (เขตทาง) is not available, so the values are estimates and editable in the app.
5. The draft 4th-revision plan would rezone Rattanakosin (reported: from ศ. to high-density residential and commercial classes). Worth a "what changes in 2027" note, not modelled.

## Sources
- Ministerial Regulation, Bangkok Comprehensive Plan 2013 (full Gazette text): https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf
- Outer Rattanakosin ordinance 2530, full text via Silpakorn University Rattanakosin resource: https://resource.lib.su.ac.th/rattanakosin/index.php/overview/2014-10-27-08-51-36/2016-09-01-07-36-31?limitstart=&showall=1
- BMA Building Control Ordinance 2544: https://download.asa.or.th/03media/04law/cba/bb/bb44-03.pdf
- BMA repeal ordinance 2566: https://download.asa.or.th/03media/04law/cba/bb/bb66.pdf
- 4th revision status: https://www.nationthailand.com/business/property/40073336, https://plan4bangkok.com/process/
- Reported draft rezoning of Rattanakosin: https://www.scancondo.com/%E0%B8%82%E0%B9%88%E0%B8%B2%E0%B8%A7%E0%B8%AA%E0%B8%B2%E0%B8%A3/dismantling-the-new-bangkok-plan-making-major-adjustments-to-9-zones-in-prime-locations-transforming-the-metropolis
