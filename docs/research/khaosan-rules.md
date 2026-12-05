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
| B. Area ordinance | ข้อบัญญัติ กทม. เรื่อง กำหนดบริเวณห้ามก่อสร้าง ... ภายในบริเวณกรุงรัตนโกสินทร์ชั้นนอก ... แขวงตลาดยอด ... พ.ศ. 2530 (Outer Rattanakosin ordinance, 1987), Royal Gazette vol. 104 part 56, 26 March 2530, pp. 108–117 | ✅ **official Gazette scan read in full** (clauses 1–13 and the annexed map; `data/bb30.pdf`). ✅ not in the 2023 repeal list (ข้อบัญญัติ กทม. ยกเลิก... พ.ศ. 2566, RG vol. 140 sp. 68 ง). ✅ no amendment listed in the ASA index of BMA area ordinances (asa.or.th/bb-zonings). The two later ordinances for the *adjoining* area (2542, amended 2565) don't cover Talat Yot. |
| C. Building control | ข้อบัญญัติ กทม. เรื่อง ควบคุมอาคาร พ.ศ. 2544 (BMA Building Control Ordinance 2001) | ✅ ch. 5 (lines and distances), definitions and parking read |

## 2. Layer A: Comprehensive Plan 2013, conservation zones (light brown, ศ.)

Khaosan is in a ศ (conservation) zone. ⚠️ **ศ.1 or ศ.2 is not yet confirmed**: the zoning map isn't in the Gazette text, and BMA GIS sites are geo-blocked from here.

| | ศ.1 (clause 31) | ศ.2 (clause 32) |
|---|---|---|
| Purpose | conservation + tourism | conservation + commerce/services/tourism |
| Max FAR (all floors of all buildings ÷ site area) | **3 : 1** | **4 : 1** |
| Min OSR (uncovered open space ÷ **total floor area**) | **10 %** | **7.5 %** |
| Permeable/planted | ≥ 50 % "ของพื้นที่ว่าง" (of the open space). The text doesn't say whether that is the open space provided or the OSR-required amount; the tool uses the open space provided (stricter, HANDOFF D28) | same |
| Multi-family residential (อาคารอยู่อาศัยรวม: condo/apartment) | **banned if total floor area > 1,000 m²** | **banned if > 1,000 m²** |
| Hotel | banned if > 50 rooms | banned if > 80 rooms |
| Commercial (พาณิชยกรรม) | banned if > 1,000 m² of operating area (31(12)) | banned if > 1,000 m², except up to 2,000 m² on a road with ≥ 16 m ROW (32(12); access test in clause 36(3)). ✅ re-read 2026-12-04. In sub-area 1 the ≥ 16 m roads are Ratchadamnoen Klang, Phra Sumen and Chakrabongse, so **this is the one use cap the ศ.1/ศ.2 switch changes** |
| Office | banned if > 1,000 m² of operating area (31(13)) | banned if > 5,000 m², except up to 10,000 m² on a ≥ 16 m road (both far above the ordinance's 300 m²) |
| Signs | > 1 m² or > 10 kg banned | same |
| Also banned (both) | factories, entertainment venues (สถานบริการ), warehouses, markets > 1,000 m², etc. | |

FAR/OSR apply to everything **except detached and semi-detached houses**.

The commercial and office caps are worded as **operating area** (พื้นที่ประกอบการ), not total floor area; the tool applies them to GFA, which is conservative.

Cross-zone clauses:
- **Clause 36:** a "permitted on a road ≥ X m" exemption requires plot frontage ≥ X m on that road (≥ 12 m for the 10 m and 12 m road classes; for the 16 m class, frontage ≥ 16 m). The road must stay ≥ X m continuously to its connection with another public road, and the plot must be within 200 m (10/12 m roads) or 300 m (16 m roads) of it.
- **Clause 40 (open-space plan ล.2/ล.3):** strictly, this binds land that the open-space map designates ล.2 (roadside) or ล.3 (waterside); the tool applies the waterway strip to any plot on a canal (conservative). Plots on a public waterway must keep a planted strip of **3 m** if the waterway is < 10 m wide, **6 m** if ≥ 10 m (applies to plots on Khlong Bang Lamphu). Plots on roads listed in the annex: 2 m planted strip from the road line. An erratum (RG vol. 130 part 91 ก, 9 Oct 2013) says the list is the one annexed to the **open-space map** (แผนผังแสดงที่โล่ง), which we don't have; not modelled.

## 3. Layer B: Outer Rattanakosin ordinance 1987

Source: the official Royal Gazette scan, `data/bb30.pdf` (ASA mirror). ✅ verified, every clause read.
⚠️ The Silpakorn web transcription (`data/text/outer_rattanakosin_ordinance_2530_th.txt`) has an extra item in clause 5, so its numbers from item 12 on are one too high. **Cite the official numbers below.**

Outer Rattanakosin is split into sub-areas 1–10 (clause 4). **Sub-area 1** is bounded NE by Khlong Rop Krung (Bang Lamphu) and Phra Sumen Rd, NW by the Chao Phraya, S by Ratchadamnoen Klang, and SW by Chao Fa Rd. ✅ **Khaosan is in sub-area 1**: confirmed on the map annexed to the ordinance, and geometrically (Khaosan lies inside the polygon built from those OSM roads and waterways).

**Clause 5: in sub-areas 1, 2 and 3 no one may build or modify** (ห้ามมิให้บุคคลใดก่อสร้างหรือดัดแปลง) these building types:

| Item | Banned | Matters to the tool? |
|---|---|---|
| 5(1) | factories | no |
| 5(2) | listed nuisance trades (with listed exceptions) | no |
| 5(3) | entertainment venues (สถานบริการ) | no |
| **5(4)** | **hotels** under the Hotel Act (โรงแรมตามกฎหมายว่าด้วยโรงแรม), no size threshold | **yes: hotel type is not permitted** |
| 5(5) | private theatres | no |
| 5(6) | warehouses > 80 m² | no |
| 5(7) | restaurants with > 300 m² of table area | no (not a tool type) |
| 5(8) | markets | no |
| 5(9) | assembly halls, except government, school and university halls | no |
| **5(10)** | **rowhouses / shophouses** (ห้องแถว ตึกแถว), except rebuilding dilapidated or fire-damaged ones to the BMA's published design (registered monuments: same position, size and form) | **yes: designs must be free-standing, not row units** |
| 5(11) | crematoria | no |
| **5(12)** | **private office buildings with > 300 m² total floor area** (ทุกชั้นรวมกัน) | **yes: office cap 300 m²** |
| **5(13)** | **department stores (ห้างสรรพสินค้า) with > 300 m² total floor area** | noted only: an ordinary shop is not a department store, so the shop type uses the plan's 1,000 m² (HANDOFF D13) |
| 5(14) | fuel storage and sale | no |
| 5(15) | sports venues | no |
| 5(16) | signs, except street/soi names, official, election, and business-name signs ≤ 5 m² in total | no (noted) |
| **5(17)** | **buildings taller than 16 m**, measured from the level of the nearest road or footpath edge (ระดับถนนหรือขอบทางเท้าที่ใกล้ที่สุด) to the highest part of the building | **yes: height cap 16 m** |

Other clauses (official text):
- **Clause 6 (sub-areas 4–9):** the clause 5 list is banned, except restaurants ≤ 400 m² of table area, private assembly halls ≤ 300 m², and office buildings. Not Khaosan.
- **Clause 7 (sub-area 10):** the clause 6 list is banned, except entertainment and food/drink venues, sports venues, theatres, department stores, signs, and buildings over 16 m, which may not exceed 37 m. Not Khaosan.
- **Clause 8:** anywhere in outer Rattanakosin, a building permitted as a non-controlled-use type may not be used as a controlled-use type (Building Control Act s.32 ¶1), except clinics without overnight beds and schools up to primary level. For the tool: the permit type is the building type the user picks; no conversions. A new condo (อาคารชุด) permitted as a condo is unaffected.
- **Clause 9:** a controlled-use building may not change its use from the one permitted.
- **Clause 10:** existing buildings of a banned type (clauses 5–7) may not be modified.
- **Clause 11:** existing uses that conflict with clauses 8–9 may not be modified or changed; the use on the day the ordinance took effect is the baseline.
- **Clause 12:** exemptions for dams, bridges, tunnels, drains and fences, and for repairs or interior modifications that don't change the outside of the building.
- **Clause 13:** permits issued before the ordinance took effect may be completed.

**Hotels on Khaosan, explained.** The ordinance bans *building or modifying* hotels; it doesn't order existing ones closed. Clauses 10–13 let buildings and uses that existed (or were already permitted) in 1987 carry on, with repairs and interior work allowed. That covers the older guesthouses. Others are likely small lodgings that fall outside the Hotel Act's definition of a hotel (my recollection: ≤ 4 rooms and ≤ 20 guests; ⚠️ not verified in the primary text), and some may simply not comply. **Tool decision:** for a *new building*, "hotel" is not permitted in sub-area 1, and the card explains why, with what the plan alone would allow (≤ 50 rooms).

## 4. Layer C: BMA Building Control Ordinance 2001

Definitions:
- Building height = vertical distance from road level to the **highest part** of the building (clause 5(7): วัดตามแนวดิ่งจากระดับถนนขึ้นไปถึงส่วนของอาคารที่สูงที่สุด). This general definition applies to clauses 49–55 and matches the ordinance's 16 m measurement.
- High-rise (อาคารสูง) = ≥ 23 m, **so it can't occur here** (16 m cap).
- Large building (อาคารขนาดใหญ่) = > 2,000 m², or ≥ 15 m tall **and** > 1,000 m². **Its own height rule** (def. 101, also def. 110 for high-rise): from ground level to the roof deck (flat roof) or the top of the top-storey wall (gable or hip roof). So the large-building test uses a different height from the 16 m cap.

Envelope rules (chapter 5):

| Clause | Rule |
|---|---|
| 49 | Height at any point ≤ **2 × horizontal distance** from that point, perpendicular, to the **opposite edge** of the public road nearest the building (ถนนสาธารณะที่อยู่ใกล้อาคารนั้นที่สุด). A sloped plane. ¶2 (roads ≥ 80 m wide) doesn't apply here. **In this area it barely binds:** with the 16 m cap and the clause 50 setbacks it cuts in only on lanes under about 4 m, by less than 1 m. |
| 50 ¶1 | Road < 6 m wide: set back ≥ **3 m from the road centreline** (all buildings) |
| 50 ¶2 | For buildings > 2 storeys or > 8 m, large buildings, shophouses, commercial buildings (so shop and office are **always** class 2), factories, public buildings, warehouses and signs (**exempt: residential "≤ 3 storeys or ≤ 10 m" and ≤ 1,000 m²**; Thai: สูงไม่เกิน 3 ชั้นหรือไม่เกิน 10 เมตร และพื้นที่ไม่เกิน 1,000 ตารางเมตร): road < 10 m → **6 m from centreline**; 10–20 m → **width/10 from the road edge**; > 20 m → **2 m from the road edge**. The tool reads the exemption **strictly** (≤ 3 storeys *and* ≤ 10 m), so it doesn't depend on how "หรือ" is read (HANDOFF D19). |
| 51 | Land at the corner of public roads 3–8 m wide with an angle < 135°: fences and walls must cut the corner with a splay of ≥ 4 m at equal angles to both road lines, and no fence, wall or part of the building may project into the splayed area. The text doesn't say whether one or both roads must be 3–8 m; the tool applies it when **at least one** is (conservative, HANDOFF D20), at all heights. |
| 52 | Open space: residential **≥ 30 % of land**; non-residential ≥ 10 % (30 % if it includes housing) |
| 52(7) | Commercial buildings (อาคารพาณิชย์, def. 106: commerce or business services, so **shop and office**), factories and public buildings need an **uncovered rear walkway ≥ 2 m** (ทางเดินหลังอาคาร), kept free of buildings, walls, pools and bin stores. ✅ read 2026-12-04; added to the envelope for shop/office (architecture §5) |
| 52(6)/53 | 52(6): commercial buildings, factories, warehouses, public buildings and any building **> 2 storeys or > 8 m**, **except residential ≤ 3 storeys**, need a front open space ≥ 6 m wide (≥ 12 m if > 3 storeys), continuous along ≥ 1/6 of the building's outer perimeter, linked to a public way by an internal road ≥ 6 m wide. Clause 53: a building on a public way (exempt from 52(3) and 52(6)) must have its side abutting the public way **longer than 1/8 of the perimeter of the building's outer plan** (เส้นรอบรูปของแผนผังภายนอกของอาคาร), and that side must be within 20 m of the public way. Measured on the **building**, not the plot. |
| 54 | Openings (windows, doors, vents, balcony edges): ≥ **2 m** from a private boundary up to storey 2 / 9 m; ≥ **3 m** at storey 3+ or above 9 m |
| 55 | Clear space all round: ≥ **1 m** if height ≤ 15 m (except houses ≤ 300 m²); ≥ **2 m** if > 15 m. This space can't be shared with another building's |
| 56 | Houses ≤ 300 m²: a wall with no openings may stand < 1 m from the boundary (< 0.5 m needs the neighbour's written consent). The tool keeps 1 m for houses (conservative) |

Parking (clauses 83–85, re-read in the Thai text 2026-12-05 for v2):
- 83(3): อาคารอยู่อาศัยรวมหรืออาคารชุด ที่มีพื้นที่ห้องชุดแต่ละห้องชุดตั้งแต่ 60 ตารางเมตรขึ้นไป; 84(3): 1 space per ห้องชุด. The tool reads it **per flat**: each flat of 60 m² or more needs a space, flats under 60 m² none. The stricter reading (any flat ≥ 60 m² puts every flat under 84(3)) is shown in the checklist row. The 60 m² is the flat's own area, so the tool compares it with the flat size in the mix, not with gross floor area (v1 compared a gross figure).
- 83(6), 84(6): offices with ≥ 300 m² of work rooms → 1 space per 60 m². 83(18), 84(18): commercial buildings (อาคารพาณิชย์) with ≥ 300 m² of usable area → 1 space per 60 m². 83 last ¶: the area excludes toilets, lifts, strong rooms and unused stores, so the tool uses net area (GFA × net-to-gross). 85: fractions round up.
- 86: a space is ≥ 2.40 × 5.00 m (perpendicular) or 2.40 × 6.00 m (parallel). Layout is not modelled; a required count shows as a warning.
- Consequences: a 1,000 m² shop at 75 % net needs 13 spaces; the 300 m² office cap stays under the trigger (225 m² net); the default flat mix keeps the 2-bed at 55 m², under the trigger.
- Restaurants ≥ 150 m² of seating, hotels and shophouses also trigger parking (not tool types).

Several buildings on one plot (v2, design D; texts re-read 2026-12-05):
- **The use caps are worded per building.** Plan 2013 cl. 31(11) lists "การอยู่อาศัยประเภทอาคารอยู่อาศัยรวมที่มีพื้นที่อาคารรวมเกิน 1,000 ตารางเมตร" (a condominium building whose total floor area exceeds 1,000 m²); ordinance 2530 cl. 5(12) bans "อาคารสำนักงานเอกชนที่มีพื้นที่ทำการทุกชั้นรวมกันเกิน 300 ตารางเมตร" (a private office building whose work area on all floors exceeds 300 m²). Neither says "all buildings on the plot".
- **FAR and OSR are defined over every building.** Plan cl. 4: FAR is "พื้นที่อาคารรวมทุกชั้นของอาคารทุกหลังต่อพื้นที่ดิน" (all floors of all buildings ÷ land), and OSR likewise "ของอาคารทุกหลัง".
- **The shop cap counts the business, not the building**: plan cl. 31(12) caps commerce by พื้นที่ประกอบการ (operating area, cl. 4: the area used for the business, inside or outside buildings). Splitting a shop into buildings doesn't raise it, so the tool keeps one total for shops.
- **The tool's reading:** the condominium and office caps apply per building, so a plot with room under FAR, OSR and the envelope can hold several capped buildings (design D). This is a reading, not settled practice: the authority may treat buildings on one plot under one owner as one project. The checklist shows it as a warning row ("Cap read per building"), the one-building designs stay the headline answer, and the headline points to D.
- **Separation (BMA 55 ¶3):** each building's clear space (1 m, 2 m above 15 m) "จะใช้ร่วมกับที่ว่างของอาคารอีกหลังหนึ่งไม่ได้" (can't be shared with another building's), so two buildings stand at least the sum apart: 2 m, 3 m or 4 m. Checked as a pass/fail row.
- **Windows between the buildings:** BMA 54 measures from a private land boundary (เขตที่ดิน), which doesn't exist between two buildings on one plot, and no clause found in the BMA 2544 text sets a window distance between them. Conservative tool reading: as if a boundary ran between them, a window keeps the BMA 54 distance (2 / 3 m) from that line and the other building its own clearance, so a window is ≥ 3–5 m from the other building's wall and ≥ 4 / 6 m from its windows. The generator designs each building on its own strip with the cut line as a side, and the checker re-measures the distances between the buildings.
- **Each building on its own:** BMA 50 setback class, BMA 53 frontage (or the 52(6) exemption), the large-building test (def. 101) and parking (cl. 83) are applied building by building. BMA 52 asks each building (อาคารแต่ละหลัง) for open space of 30 % of the land (residential): the generator meets it strip by strip, each building on its own share of the land, and the checker re-measures it on the whole plot, as it does the plan's OSR and planted share.

## 5. What this means for the tool (early insight)

For a Khaosan plot the binding constraint changes with building type:
- **Condo/apartment:** usually the **1,000 m² total-floor-area cap** (plan), not FAR or height.
- **Office:** 300 m² (ordinance 5(12)), far below FAR.
- **Commercial/shop:** **1,000 m²** (plan 31). The ordinance's 300 m² cap (5(13)) is for department stores only; candidate checked and decided (HANDOFF D13).
- **Detached house:** no FAR/OSR, but 16 m, 30 % open space and setbacks apply.
- **Hotel:** not permitted for new construction (ordinance 5(4)).
- **Height:** 16 m (ordinance 5(17)), often further cut by the 2:1 road rule on narrow sois.
- **Form:** no new rowhouses/shophouses (ordinance 5(10)), so designs are free-standing buildings.

Worked example (ศ.1, 800 m² plot, condo): FAR allows 2,400 m², but the use cap allows only **1,000 m²**. Open space must be max(30 % × 800 = 240 m², 10 % × 1,000 = 100 m²) = **240 m²**. Height ≤ 16 m (≤ 15 m keeps the side clearance at 1 m).

Thai land units for display: 1 rai = 1,600 m²; 1 ngan = 400 m²; 1 square wah = 4 m².

## 6. Open items
1. ⚠️ **ศ.1 vs ศ.2 for Khaosan:** not confirmed (the official map is geo-blocked here). **Low impact:** the binding limits come from use caps that are the same in both zones (condo 1,000 m² in the plan; office and department store 300 m² and height 16 m in the ordinance; hotels banned by the ordinance; houses exempt from FAR). Only FAR (3 vs 4) and OSR (10 % vs 7.5 %) change, and they rarely bind here. Can be switched later in the rule table.
2. ✅ Sub-area 1 covers Khaosan: confirmed on the ordinance's annexed map (closed 2026-12-04).
3. ✅ Amendments: none in the ASA index of BMA area ordinances; not in the 2023 repeal list (closed 2026-12-04).
4. Road right-of-way widths: **estimated in step 2** (see `site-data-and-stack.md`; Khaosan 14.7 m from its OSM area polygon). Legal ROW (เขตทาง) is not available, so the values are estimates and editable in the app.
5. The draft 4th-revision plan would rezone Rattanakosin (reported: from ศ. to high-density residential and commercial classes). Worth a "what changes in 2027" note, not modelled.

## Sources
- Ministerial Regulation, Bangkok Comprehensive Plan 2013 (full Gazette text): https://download.asa.or.th/03media/04law/cpa/mr56-bma.pdf
- Outer Rattanakosin ordinance 2530, **official Royal Gazette scan** (vol. 104 part 56, pp. 108–117, with the annexed map): http://download.asa.or.th/03media/04law/cba/bb/bb30.pdf (copy in `data/bb30.pdf`; index of BMA area ordinances: https://asa.or.th/bb-zonings/)
- Same ordinance, Silpakorn University web transcription (⚠️ clause 5 numbering off by one from item 12): https://resource.lib.su.ac.th/rattanakosin/index.php/overview/2014-10-27-08-51-36/2016-09-01-07-36-31?limitstart=&showall=1
- BMA Building Control Ordinance 2544: https://download.asa.or.th/03media/04law/cba/bb/bb44-03.pdf
- BMA repeal ordinance 2566: https://download.asa.or.th/03media/04law/cba/bb/bb66.pdf
- 4th revision status: https://www.nationthailand.com/business/property/40073336, https://plan4bangkok.com/process/
- Reported draft rezoning of Rattanakosin: https://www.scancondo.com/%E0%B8%82%E0%B9%88%E0%B8%B2%E0%B8%A7%E0%B8%AA%E0%B8%B2%E0%B8%A3/dismantling-the-new-bangkok-plan-making-major-adjustments-to-9-zones-in-prime-locations-transforming-the-metropolis
