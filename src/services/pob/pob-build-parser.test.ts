import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { decodePobCode, parsePobXml } from "./pob-build-parser";

const xml = `<?xml version="1.0"?><PathOfBuilding>
<Build mainSocketGroup="1" ascendClassName="Juggernaut" level="98" className="Marauder">
  <PlayerStat value="6701956" stat="CombinedDPS"/><PlayerStat value="46578" stat="TotalEHP"/>
  <PlayerStat value="12673" stat="PhysicalMaximumHitTaken"/><PlayerStat value="42688" stat="FireMaximumHitTaken"/>
  <PlayerStat value="33540" stat="ColdMaximumHitTaken"/><PlayerStat value="35000" stat="LightningMaximumHitTaken"/>
  <PlayerStat value="8908" stat="ChaosMaximumHitTaken"/><PlayerStat value="8431" stat="Life"/>
</Build>
<Skills activeSkillSet="1"><SkillSet id="1"><Skill slot="Weapon 1" label="Kinetic Blast"><Gem level="20" quality="20" nameSpec="Kinetic Blast" skillId="KineticBlast"/><Gem level="20" quality="20" nameSpec="Greater Multiple Projectiles Support" skillId="SupportGreaterMultipleProjectiles"/></Skill><Skill slot="Helmet"><Gem level="20" nameSpec="Determination" skillId="Determination"/></Skill></SkillSet></Skills>
<Import importLink="https://example.com/profile/ActualCharacter"/>
<Items activeItemSet="2"><Item id="10">
Item Class: Wands
Rarity: RARE
Glyph Chant
Kinetic Wand
Item Level: 85
Implicits: 1
Adds 82 to 136 Chaos Damage
17% increased Attack Speed
</Item><Item id="11">
Rarity: UNIQUE
Mageblood
Heavy Belt
Item Level: 85
Implicits: 1
+40 to Strength
</Item><Item id="14">
Item Class: Utility Flasks
Rarity: MAGIC
Chemist&apos;s Granite Flask of the Armadillo
Granite Flask
Item Level: 85
Implicits: 0
20% increased Armour during Effect
</Item>
<ItemSet id="1"><Slot itemId="0" name="Weapon 1"/></ItemSet>
<ItemSet id="2"><Slot itemId="10" name="Weapon 1"/><Slot itemId="11" name="Belt"/><Slot itemId="14" name="Flask 1"/></ItemSet></Items>
</PathOfBuilding>`;

const kalandrasTouchXml = xml
  .replace('<ItemSet id="1">', `<Item id="12">
Item Class: Rings
Rarity: RARE
Mirror Knot
Amethyst Ring
Implicits: 1
+23% to Chaos Resistance
+55 to Strength
</Item><Item id="13">
Item Class: Rings
Rarity: UNIQUE
Kalandra&apos;s Touch
Ring
Implicits: 0
Reflects your other Ring
</Item>
<ItemSet id="1">`)
  .replace(
    '<ItemSet id="2"><Slot itemId="10" name="Weapon 1"/><Slot itemId="11" name="Belt"/><Slot itemId="14" name="Flask 1"/></ItemSet>',
    '<ItemSet id="2"><Slot itemId="10" name="Weapon 1"/><Slot itemId="11" name="Belt"/><Slot itemId="14" name="Flask 1"/><Slot itemId="12" name="Ring 1"/><Slot itemId="13" name="Ring 2"/></ItemSet>',
  );

describe("PoB build parser", () => {
  it("decodes URL-safe base64 zlib exports", async () => {
    const code = deflateSync(xml).toString("base64url");
    expect(await decodePobCode(code)).toBe(xml);
  });

  it("reads character details, metrics, main skill, and the active item set", () => {
    const build = parsePobXml(xml);
    expect(build.character).toMatchObject({ name: "ActualCharacter", className: "Marauder", ascendancy: "Juggernaut", level: 98, mainSkill: "Kinetic Blast" });
    expect(build.skillGroups).toEqual([
      { id: "skill-group-1", label: "Kinetic Blast", slot: "Weapon 1", isMain: true, gems: [
        { name: "Kinetic Blast", level: 20, quality: 20, isSupport: false, enabled: true },
        { name: "Greater Multiple Projectiles Support", level: 20, quality: 20, isSupport: true, enabled: true },
      ] },
      { id: "skill-group-2", label: "Determination", slot: "Helmet", isMain: false, gems: [
        { name: "Determination", level: 20, quality: 0, isSupport: false, enabled: true },
      ] },
    ]);
    expect(build.metrics).toMatchObject({ totalDps: 6701956, effectiveHitPool: 46578, elementalMaxHit: 33540 });
    expect(build.dpsMetric).toBe("CombinedDPS");
    expect(build.equipment.weapon).toMatchObject({ name: "Glyph Chant", baseType: "Kinetic Wand", rarity: "rare" });
    expect(build.equipment.weapon.itemClass).toBe("Wands");
    expect(build.equipment.weapon.rawText).toContain("Glyph Chant");
    expect(build.equipment.weapon.modifiers.map((modifier) => modifier.label)).toContain("Adds 82 to 136 Chaos Damage");
    expect(build.equipment.belt).toMatchObject({ name: "Mageblood", baseType: "Heavy Belt", rarity: "unique" });
    expect(build.flasks).toHaveLength(5);
    expect(build.flasks?.[0]).toMatchObject({ name: "Chemist's Granite Flask of the Armadillo", baseType: "Granite Flask", rarity: "magic" });
    expect(build.flasks?.[0].rawText).toContain("20% increased Armour during Effect");
    expect(build.flasks?.[1].id).toBe("empty-flask2");
  });

  it("displays relics as uniques without rewriting the PoB export", () => {
    const relicXml = xml.replace("Rarity: UNIQUE", "Rarity: RELIC");
    const build = parsePobXml(relicXml);
    expect(build.equipment.belt).toMatchObject({ rarity: "unique", name: "Mageblood", baseType: "Heavy Belt" });
    expect(build.equipment.belt.rawText).toContain("Rarity: RELIC");
    expect(build.sourceXml).toBe(relicXml);
  });

  it("keeps unknown rarity labels out of the inventory style lookup", () => {
    const build = parsePobXml(xml.replace("Rarity: UNIQUE", "Rarity: FUTURE"));
    expect(build.equipment.belt.rarity).toBe("normal");
    expect(build.equipment.belt.rawText).toContain("Rarity: FUTURE");
  });

  it("uses Full DPS when the saved build enables and calculates it", () => {
    const fullDpsXml = xml.replace(
      '<PlayerStat value="6701956" stat="CombinedDPS"/>',
      '<PlayerStat value="6701956" stat="CombinedDPS"/><PlayerStat value="9100000" stat="FullDPS"/>',
    );
    const build = parsePobXml(fullDpsXml);
    expect(build.metrics.totalDps).toBe(9_100_000);
    expect(build.dpsMetric).toBe("FullDPS");
  });

  it("detects Kalandra's Touch and imports the other ring as its displayed copy", () => {
    const build = parsePobXml(kalandrasTouchXml);

    expect(build.kalandrasTouch).toEqual({ touchSlot: "ring2", sourceSlot: "ring1" });
    expect(build.equipment.ring1).toMatchObject({ name: "Mirror Knot", baseType: "Amethyst Ring" });
    expect(build.equipment.ring2).toMatchObject({ name: "Mirror Knot", baseType: "Amethyst Ring" });
    expect(build.equipment.ring2.id).not.toBe(build.equipment.ring1.id);
    expect(build.equipment.ring2.rawText).toBe(build.equipment.ring1.rawText);
  });
});
