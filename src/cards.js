// G2 (Gremlins & Goobers) card database: every card, exactly as printed.
//
// docs/05-how-cards-work.md has the full guide to this file, including every
// optional extra ({ limit, types, restricted, ... }) and what it does.
//
// This file only DESCRIBES cards (name, cost, attack, health, rules text,
// picture). What a card does when played is written in abilities.js, or in
// engine.js for abilities that change a step of the game.
//
// One line per card, using these helpers:
//   m(id, name, cost, attack, health, rarity, text, images, extra)   a monster
//   e(id, name, rarity, text, images, extra)                         an Effect card
//   u(id, name, baseId, +attack, +health, rarity, text, images, x)   an Upgrade Monster
//
// id is the name the code uses for the card: lower case with underscores. It is
// also what deck lists store, so never rename an id once decks exist.
// images lists the picture files in the project folder (alternate art included);
// the first one is the one shown.
// cost is how many of your monsters you must sacrifice to summon it. 0 means an
// ordinary summon. Guardian Angel and Forfalgandr print "X" (costX): the creator
// says that means "no cost", which is not the same as 0, so cards that look at
// cost (Tsunami) do not see them.

/**
 * @typedef {Object} CardDef
 * @property {string} id
 * @property {string} name
 * @property {'monster'|'effect'|'upgrade'} type   upgrade = "Upgrade Monster", placed on the monster named in `base`
 * @property {'reaction'|'equip'} [kind] effect cards printed as "Reaction" or "Equip" (both count as Effect cards)
 * @property {string[]} [types]   printed type line (set 2 on); see typesOf() for older cards
 * @property {string} [base]      upgrades: id of the monster it is placed on
 * @property {number} [set]       2 for the second set; `no` is its collector number
 * @property {number} [no]
 * @property {'common'|'uncommon'|'rare'} rarity   ● / ◆ / ★ on the card
 * @property {string} text
 * @property {string[]} images
 * @property {number} [cost]      monsters only
 * @property {number} [atk]       monsters only
 * @property {number} [hp]        monsters only
 * @property {boolean} [reaction] effect cards that can only be played in response to something
 * @property {boolean} [restricted] monsters that cannot be summoned the ordinary way
 * @property {number} [limit]     max copies per deck (overrides the format default)
 */

const C = 'common', U = 'uncommon', R = 'rare';

/** @returns {CardDef} */
function m(id, name, cost, atk, hp, rarity, text, images, extra = {}) {
  return { id, name, type: 'monster', cost, atk, hp, rarity, text, images, ...extra };
}
/** @returns {CardDef} */
function e(id, name, rarity, text, images, extra = {}) {
  return { id, name, type: 'effect', rarity, text, images, ...extra };
}

/** Upgrade Monster: +atk/+hp, placed on the monster `base`. */
function u(id, name, base, atk, hp, rarity, text, images, extra = {}) {
  return { id, name, type: 'upgrade', base, atk, hp, rarity, text, images, ...extra };
}
/** Set 2 cards carry their collector number and printed type line. */
const s2 = (no, types = []) => ({ set: 2, no, ...(types.length ? { types } : {}) });

/** @type {CardDef[]} */
export const CARD_LIST = [
  // ---------------------------------------------------------------- monsters
  m('lichryre', 'Lichryre', 7, 6, 2, R,
    'When this monster is targeted for an attack, you may search your deck for a monster and play it immediately. That monster is the new target for the attack. (Shuffle after.)',
    ['lichryre.png', 'lich_1.png', 'lichFull1.png', 'lichFA2.png'], { limit: 1, types: ['Demon', 'Fiend'] }), // set 2 #39 adds "(not Upgrade Monster)"
  m('thraxa', "Thraxa, Greta's Sentinel", 0, 0, 6, U,
    'If a "Greta, Botany Witch" you control would be targeted for an attack, this monster must be attacked instead.',
    ['image_1.png']), // printed health 0 is a misprint; rules say 6
  m('winged_serpent', 'Winged Serpent', 0, 1, 1, C,
    'If this monster is targeted for an attack, flip a coin; if heads, negate the attack.',
    ['wingedSerpent.png', 'wSerp.png'], { types: ['Serpent'] }), // set 2 #43 says heads (set 1 said tails)
  m('wizard_teddy', 'Wizard Teddy', 0, 1, 1, C,
    'Summon: Gain 1 point for every unique monster you control.',
    ['wizTed.png']),
  m('varm', 'Varm, Gremlin Fiend', 2, 3, 2, U,
    'If you gained any points this turn, this monster may attack 1 extra time for each point gained.',
    ['varm.png']),
  m('axolotitan', 'Axolotitan', 3, 3, 4, R,
    'When this monster is destroyed, you may play a Salamicro from your hand or discard pile.',
    ['titan.png', 'titanGold.png']),
  m('snimby', 'Snimby', 1, 1, 3, C,
    'If this monster is destroyed by combat damage, you lose 0 points this turn.',
    ['snimby_1.png', 'snimby.png'], { types: ['Sea Monster'] }), // set 2 #17
  m('terbyte', 'Terbyte', 0, 1, 1, C,
    'This monster may attack directly.',
    ['terbyte.png']),
  m('storgis', 'Storgis, Mine Keeper', 1, 2, 2, U,
    'When this monster is targeted for an attack, your opponent discards 1 card from the top of their deck.',
    ['storgis.png']),
  m('spudnik', 'Spudnik', 0, 1, 1, C,
    'When you attack with this card, you may flip it face down. When this card is flipped, it is removed from the game. Flip it face up at the start of your next turn.',
    ['spudnik.png']),
  m('solgorath', 'Solgorath, Fiend Warlord', 3, 3, 3, R,
    'When this monster attacks an opponent directly, this monster gets +1 ATK.',
    ['solgorath.png']),
  m('salamicro', 'Salamicro', 0, 0, 1, C,
    'When this monster is destroyed, you may summon Axolotitan from your hand or discard pile.',
    ['salamicro.png']),
  m('saber_cat', 'Saber Cat', 0, 1, 1, C,
    'Summon: You may shuffle your deck. If you do, draw 1 card.',
    ['sabCat.png']),
  m('roastiserie', 'Roastiserie', 1, 2, 2, U,
    'When this monster attacks, all players must discard 1 card from the top of their deck.',
    ['roast.png']),
  m('skuldug', 'Skuldug, Fiend Jester', 1, 1, 2, U,
    'Summon: Flip a coin; if heads, target monster gains +1 ATK. If tails, target monster loses -1 ATK.',
    ['skuldug.png']),
  m('shriek_flower', 'Shriek Flower', 1, 2, 2, U,
    "Summon: Target monster your opponent controls can't attack next turn.",
    ['shriek.png']),
  m('shockfin_eel', 'Shockfin Eel', 1, 2, 1, U,
    "If this monster is destroyed by combat, the attacking monster can't attack for 2 turns.",
    ['shock.png']),
  m('shifclops', 'Shifclops', 0, 1, 1, C,
    'If this monster is targeted by an attack or effect, you may flip a coin; if heads, return this monster to your deck.',
    ['shifclops.png']),
  m('the_reaper', 'The Reaper', 4, 3, 3, R,
    'Summon: Deal 1 damage to each monster an opponent controls for each monster in your Discard Pile.',
    ['reaper.png'], { limit: 1 }),
  m('psy_witch', 'Psy Witch', 1, 2, 2, C,
    'Summon: Gain 1 point for every other Witch on your field.',
    ['psywitch.png']),
  m('battle_pigeon', 'Battle Pigeon', 0, 1, 1, C,
    'When this monster attacks, you may flip a coin; if heads, this monster gains +1 ATK for the rest of this turn.',
    ['pigeon.png']),
  m('nona', "Nona, Clair's Sentinel", 0, 0, 6, U,
    'If a "Clair, Necro Witch" you control would be targeted for an attack, this monster must be attacked instead.',
    ['nona.png']),
  m('frog_nomad', 'Frog Nomad', 0, 1, 1, C,
    'If this monster attacked this turn, you may shuffle it into your deck.',
    ['nomad.png']),
  m('muglu', 'Muglu', 1, 1, 2, C,
    'When an opposing player plays an Effect card, you may discard 1 card to draw 1 card.',
    ['muglu new.png', 'muglu.png'], { types: ['Sea Monster'] }), // set 2 #2
  m('mad_science_gremlin', 'Mad Science Gremlin', 3, 3, 2, R,
    "Summon: Target monster is sent to the bottom of its controller's deck.",
    ['msg.png']),
  m('krozik', 'Krozik', 4, 5, 4, R,
    'Gain 1 point every time you destroy a monster in combat.',
    ['krozik.png', 'krozikGold.png', 'armorGrem.png']),
  m('korthus', "Korthus, Bonbon's Sentinel", 0, 0, 6, U,
    'If a "Bonbon, Gatherer Witch" you control would be targeted for an attack, this monster must be attacked instead.',
    ['korthus.png']),
  m('legion_knight', 'Legion Knight', 2, 3, 2, U, '', ['knight.png']),
  m('king_frog', 'King Frog', 4, 4, 2, R,
    'While this monster is on the field, all Frog monsters you control may attack 1 extra time this turn.',
    ['kfrog.png']),
  m('mecha_mantis', 'Mecha Mantis', 0, 1, 2, C,
    'When this monster deals damage to a player, the damage is doubled.',
    ['mecham.png']),
  m('gretas_pet_snail', "Greta's Pet Snail", 0, 1, 1, C,
    'This monster takes 1 less damage from attacks.',
    ['gsnail.png']),
  m('gunslinger_gremlin', 'Gunslinger Gremlin', 0, 2, 1, C, '', ['gsgrem.png']),
  m('greta', 'Greta, Botany Witch', 3, 2, 3, R,
    'Every monster you control (Except this one) gains +1 ATK +1 HP for every "Greta" monster you control.',
    ['greta.png']),
  m('gourdian', 'Gourdian', 2, 1, 4, U,
    'If one of your monsters is targeted for an attack, you may choose this card as a new target. (once per turn.)',
    ['gourd.png']),
  m('glorp', 'Glorp', 0, 1, 1, C,
    'You may discard this card to draw 2 cards.',
    ['glorp.png']),
  m('guardian_angel', 'Guardian Angel', 0, 1, 4, C,
    'You may only summon this monster when one of your monsters is targeted for an attack. This monster becomes the new target for the attack.',
    ['gAngel.png'], { restricted: true, costX: true }), // creator: "X" = no cost, which is not a 0 cost
  m('fyndrim', 'Fyndrim, Fiend Golem', 2, 3, 4, U,
    'If you sacrificed 2 Fiend monsters to summon this monster, this monster gains +2 ATK +2 HP.',
    ['fyndrim.png']),
  m('ghoul_soldier', 'Ghoul Soldier', 0, 1, 1, C,
    'When this card destroys a monster, the owner of the destroyed monster discards the top card of their deck.',
    ['gsoldier.png']),
  m('forfalgandr', 'Forfalgandr', 0, 0, 0, R,
    'You may only summon this monster when 2 or more of your monsters are destroyed. Gains +1 ATK +1 HP for each monster destroyed on the turn this monster is summoned.',
    ['forfal.png', 'forfalGold.png'], { restricted: true, costX: true }),
  m('feral_gremlin', 'Feral Gremlin', 0, 1, 1, C,
    'Summon: This card deals 1 damage to any monster that doesn\'t have "Gremlin" in its name.',
    ['fgremlin.png']),
  m('faerie_swarm', 'Faerie Swarm', 2, 2, 2, R,
    'Summon: Create 3 Fae Counters and place them on this card. During your turn: You may remove any amount of Fae Counters from this card to attack 1 extra time for each Fae Counter removed.',
    ['fae.png']),
  m('egewyrm', 'Egewyrm', 4, 4, 4, R,
    "Summon: Flip a coin; If heads, send target monster back to its owner's hand.",
    ['ege.png']),
  m('derek', 'Derek the Strong', 3, 4, 3, U, '', ['derek.png']),
  m('deadwood', 'Deadwood', 1, 2, 2, U,
    'When this monster attacks a player directly, deal twice the damage.',
    ['deadwood.png']),
  m('clair', 'Clair, Necro Witch', 3, 2, 3, R,
    'Once per turn, you may discard 1 card to summon any monster from your discard pile.',
    ['clair_1.png']),
  m('bunnit', 'Bunnit', 0, 1, 1, C,
    "If you are directly targeted for an attack, you may summon this monster on an opponent's turn.",
    ['bunnit.png']),
  m('bullet', "Bullet, Bonbon's Pet", 0, 0, 1, R,
    'Summon: This monster gains +2 ATK +1 HP for each "Bonbon" monster you control.',
    ['bullet.png']),
  m('bug', 'Bug, Thief', 0, 1, 1, C,
    'When an opponent plays an Effect card, you may flip a coin; If heads, you play that Effect instead.',
    ['bug.png']),
  m('common_lizard', 'Common Lizard', 0, 2, 1, C, '', ['comLiz.png']),
  m('common_frog', 'Common Frog', 0, 1, 2, C, '', ['comFrog.png']),
  m('bonbon', 'Bonbon, Gatherer Witch', 3, 2, 3, R,
    'When you play an Effect card, you may activate it twice. (Non-stacking)',
    ['bonbon new.png', 'bonbon.png', 'bonbonGold.png'], { types: ['Bonbon', 'Witch'] }), // set 2 #13 adds "(Non-stacking)"
  m('bomb_turtle', 'Bomb Turtle', 0, 1, 1, C,
    'When this monster is destroyed, target player loses 1 point.',
    ['bombturt.png']),
  m('beebop', 'Beebop, Bloodsucker', 1, 1, 1, C,
    'When this monster deals damage to a player, it gains health equal to the damage dealt.',
    ['beebop.png']),
  m('balthos', 'Balthos, Gremlin King', 4, 3, 2, R,
    'Every "Gremlin" monster you control gains +1 ATK +1 HP at the start of your turn. When this monster leaves your field, destroy all "Gremlin" monsters you control.',
    ['balthos.png']),
  m('axol_45', 'Axol-45', 2, 1, 3, U,
    'When this monster attacks, roll a d6 dice; this monster may attack X additional times, where X is the number on the d6.',
    ['axol.png']),
  m('armored_gremlin', 'Armored Gremlin', 0, 0, 3, C,
    'When this monster is destroyed, target monster gains 1 HP.',
    ['armorGrem_1.png']),

  // ------------------------------------------------------------ effect cards
  e('bonbons_wand', "Bonbon's Wand", U, 'Play any 1 Effect card from your discard pile.', ['bWand.png']),
  e('tsunami', 'Tsunami', U, "Send all monsters under 2 cost back to their owner's hand. Each player loses 1 point.", ['tsunami.png']),
  e('timetwister', 'Timetwister', R, 'Flip a coin; if heads, your monsters may attack twice this turn.', ['time.png']),
  e('temporary_truce', 'Temporary Truce', U, 'No players may attack on their next turn.', ['tempt.png']),
  e('tax_cut', 'Tax Cut', C, 'For the rest of this turn, monsters you Sacrifice Summon cost 1 less to summon.', ['taxcut.png']),
  e('split_the_bill', 'Split The Bill', C, 'Play this card when you lose 3 or more points in 1 turn. Target player loses that many points as well.', ['split.png'], { reaction: true }),
  e('soul_jar', 'Soul Jar', R, 'The next monster you Sacrifice Summon costs 2 less to summon.', ['souljar.png'], { limit: 2 }),
  e('self_defense_ducky', 'Self Defense Ducky', C, "When you are targeted for a direct attack, negate the attack and end the attacking enemy's turn.", ['sdd.png'], { reaction: true }),
  e('reapers_scythe', "Reaper's Scythe", U, "Discard a card from an opponent's hand at random. If you do, gain 1 point.", ['scythe.png']),
  e('roadblock', 'Roadblock', U, 'Target player cannot play any Effect cards on their next turn.', ['roadblock.png']),
  e('retreat_order', 'Retreat Order', C, 'Put one of your monsters on your field back in your hand.', ['retreat.png']),
  e('fiendish_relic_mask', 'Fiendish Relic Mask', U, 'Target monster becomes a fiend in addition to its other attributes and gains +1 ATK +1 HP.', ['relic.png']),
  e('meditation', 'Meditation', C, 'Discard 1 card to gain 1 point.', ['meds.png']),
  e('hailstorm', 'Hailstorm', C, "Every monster in play loses 1 HP. If any monster's HP would go below 1, that monster is destroyed.", ['hstorm.png']),
  e('gretas_wand', "Greta's Wand", U, 'Any "Greta, Botany Witch" you control gains +1 ATK +1 HP.', ['gretaWand.png']),
  e('forbidden_power', 'Forbidden Power', U, 'If your monsters gained any ATK this turn, double the amount gained.', ['power.png', 'fpower.png']), // set 2 #52
  e('effect_shield', 'Effect Shield', U, "When an opponent plays an Effect card, cancel that card's effect.", ['eshield.png'], { reaction: true }),
  e('deflect', 'Deflect', C, 'If a monster would destroy one of your monsters, cancel the attack.', ['deflect.png'], { reaction: true }),
  e('clairs_wand', "Clair's Wand", R, "You may summon 1 extra monster this turn, using target opponent's monsters as sacrifice.", ['cWand.png'], { limit: 1 }),
  e('clairvoyance', 'Clairvoyance', U, 'Target opponent reveals 1 card at random from their hand.', ['clairvoy.png']),
  e('balthoss_spear', "Balthos's Spear", U, 'Gremlin monsters you control may attack twice this turn. (Effect does not stack)', ['bspear.png']),
  e('cutlass', 'Cutlass', C, 'Target monster gains +1 ATK.', ['cutlass.png']),
  e('bounce_back', 'Bounce Back', C, 'If one of your monsters would take damage, target monster takes the damage instead.', ['bback.png'], { reaction: true }),
  e('explode', 'EXPLODE!!', R, 'If a monster targets one of your monsters for an attack, destroy that monster instead.', ['0c4f35dd87333d59.png'], { reaction: true, limit: 2 }),

  // ================================================================= set 2
  // -------------------------------------------------------------- monsters
  m('mothman', 'Mothman', 2, 2, 2, U,
    "SUMMON: Flip a coin. If heads, send target monster back to its owner's hand.",
    ['mothman.png'], s2(3, ['Cryptid'])),
  m('wendigo', 'Wendigo', 0, 9, 6, R,
    "This card may only be summoned if there are 4 Blood Ritual cards in your discard pile. This card may attack as many targets on your opponent's field as possible.",
    ['wendigo.png'], { ...s2(6, ['Cryptid', 'Fiend']), restricted: true, costX: true, limit: 1 }),
  m('the_hat_man', 'The Hat Man', 5, 3, 5, R,
    'As long as this card is on your field, opponents cannot summon without paying 1 point.',
    ['hatman.png'], s2(8, ['Cryptid', 'Demon'])),
  m('medford_shmoos', 'Medford Shmoos', 0, 1, 1, C,
    'When any of your Alien monsters would be targeted for an attack, you may choose this monster as the new target.',
    ['shmoos.png'], s2(9, ['Cryptid', 'Alien'])),
  m('the_rake', 'The Rake', 3, 3, 2, R,
    'Your opponent cannot declare any attacks against your Demon monsters unless they pay 1 point per attack.',
    ['rake.png'], s2(10, ['Cryptid', 'Demon'])),
  m('billdad', 'Billdad', 0, 1, 1, C,
    'Once per turn, you may flip a coin. If heads, discard a Sea Monster card from your deck. If you do, this monster gets +1 ATK.',
    ['billdad.png'], s2(11, ['Cryptid'])),
  m('loveland_frogman', 'Loveland Frogman', 0, 0, 1, C,
    'Once during any turn, you may sacrifice this monster to reduce all damage done to your Frog monsters to 0.',
    ['frogman.png'], s2(12, ['Cryptid', 'Frog'])),
  m('nessie', 'Nessie', 3, 2, 2, U,
    'If this monster dealt damage to a Cryptid monster this turn, this monster may attack 1 additional time. (Effect does not stack.)',
    ['image.png'], s2(14, ['Cryptid', 'Sea Monster'])),
  m('armored_lizard', 'Armored Lizard', 1, 1, 4, C,
    'If one of your Lizard monsters would be targeted for an attack, flip a coin; If heads, you may summon this monster immediately without paying the Sacrifice Cost.',
    ['armliz.png'], s2(16, ['Lizard'])),
  m('uncommon_lizard', 'Uncommon Lizard', 1, 3, 2, U, '', ['ulizard.png'], s2(19, ['Lizard'])),
  m('pamola', 'Pamola', 3, 3, 2, R,
    "Once per turn, you may select an opponent's monster. That monster cannot attack or activate effects on its user's next turn.",
    ['pamola.png'], s2(21, ['God', 'Cryptid'])),
  m('cassie', 'Cassie', 1, 1, 2, C,
    'If you control a Nessie, this monster cannot be destroyed.',
    ['cassie.png'], s2(23, ['Cryptid', 'Sea Monster'])),
  m('phoenix', 'Phoenix', 0, 3, 2, R,
    'You may only summon this monster from the discard pile.',
    ['phoenix.png'], { ...s2(24, ['Cryptid']), onlyFromDiscard: true }),
  m('bomblin', 'Bomblin', 0, 1, 1, C,
    'If this monster is destroyed by combat, the attacking opponent must either lose 1 point or discard 1 monster card from their field. (their choice)',
    ['bomblin.png'], s2(25, ['Gremlin'])),
  m('dover_demon', 'Dover Demon', 0, 1, 1, C,
    'All Cryptid monsters get +1 HP and all Demon monsters get +1 ATK. (except this monster)',
    ['dover.png'], s2(31, ['Cryptid', 'Demon'])),
  m('arm_of_cthuhlu', 'Arm of Cthuhlu', 0, 1, 1, R, '', ['armCthuhlu.png'], s2(32, ['Demon'])),
  m('head_of_cthuhlu', 'Head of Cthuhlu', 0, 1, 1, R, '', ['headCthuhlu.png'], s2(33, ['Cryptid'])),
  m('cthuhlu', 'Cthuhlu, Lord of the Deep', 0, 6, 6, R,
    'You may only summon this monster by sacrificing 2 "Arm of Cthuhlu" and 1 "Head of Cthuhlu" from your field. All God monsters cannot be destroyed by combat.',
    ['cthuhlu.png'], { ...s2(34, ['Cryptid', 'God', 'Demon']), restricted: true, costX: true, ritual: { arm_of_cthuhlu: 2, head_of_cthuhlu: 1 } }),
  m('sol_glare', 'Sol Glare', 1, 1, 2, C,
    'If a player loses any points due to this card attacking them or their monster(s), they must flip a coin; if tails, they must discard 1 card from their hand.',
    ['solglare.png'], s2(36, ['God'])),
  m('lichryre_revival', 'Lichryre, Revival', 4, 3, 2, U,
    'If this monster would be destroyed by combat, you may search your Discard and summon 1 Monster with a sacrifice cost less than or equal to the attacking Monster. The summoned monster becomes the new target of the attack.',
    ['lichR.png'], s2(38, ['Demon', 'Fiend'])),
  m('wyrm_of_apep', 'Wyrm of Apep', 4, 0, 0, R,
    "When this monster is summoned, discard your hand and draw 3 cards. This Monster's ATK and HP are equal to the number of cards in your hand.",
    ['wyrmApep.png'], { ...s2(41, ['God', 'Serpent']), statsX: true }),
  m('visage_of_apep', 'Visage of Apep', 0, 1, 1, C,
    'You may pay 1 point to sacrifice this Monster and draw 3 cards; if any of them are an "Apep" card or Serpent Monster, you may reveal that card(s) and summon this Monster back to the field from your Discard.',
    ['visageAtem.png'], s2(42, ['Serpent'])),
  m('egg_of_winged_serpent', 'Egg of Winged Serpent', 0, 0, 1, C,
    'You may sacrifice this Monster; Search your deck for "Winged Serpent Lv. 5" or "Winged Serpent Lv. 10" and add it to your hand. (Shuffle after.)',
    ['eggserpent.png'], s2(44, ['Serpent'])),
  m('winged_serpent_lv5', 'Winged Serpent Lv. 5', 3, 3, 2, U,
    'You may only summon this Monster if "Winged Serpent" is one of the sacrificed Monsters. When this Monster is targeted for an attack, flip a coin; If heads, negate the attack and the owner of the attacking monster loses 1 point.',
    ['wingSerp5.png'], { ...s2(45, ['Serpent']), restricted: true, needs: 'winged_serpent' }),
  m('winged_serpent_lv10', 'Winged Serpent Lv. 10', 5, 4, 3, U,
    'You may only summon this Monster if "Winged Serpent Lv. 5" is one of the sacrificed Monsters. When this Monster is targeted for an attack, flip a coin; If heads, negate the attack and destroy the attacking Monster.',
    ['wing10.png'], { ...s2(46, ['Serpent', 'God']), restricted: true, needs: 'winged_serpent_lv5' }),
  m('micro_dragon', 'Micro Dragon', 0, 3, 2, C, '', ['mdragon.png'], s2(47, ['Serpent', 'Lizard'])),
  m('gremlin_warrior', 'Gremlin Warrior', 1, 2, 2, C,
    'If an opponent targets a Gremlin Monster you control, they must discard 1 card for each Gremlin they target.',
    ['gWarrior.png'], s2(48, ['Gremlin'])),
  m('haired_death_frog', 'Haired Death Frog', 2, 2, 2, U,
    "When this Monster destroys an opponent's Monster, all Frog Monsters you control get +1 HP.",
    ['Death frog.png'], s2(50, ['Frog', 'Demon'])),
  m('bullfrog', 'Bullfrog', 0, 2, 2, U,
    'This Monster is unaffected by card effects.',
    ['bullfrog.png'], s2(51, ['Frog'])),
  m('the_hodag', 'The Hodag', 2, 1, 3, U,
    'Every draw phase that this Monster is on your field, all opponents must discard 1 card or lose 1 point. (Non-stacking)',
    ['hodag.png'], s2(53, ['Cryptid'])),
  m('fresno_nightcrawlers', 'Fresno Nightcrawlers', 0, 1, 1, C,
    'SUMMON: You may reveal any number of Alien monsters in your hand and shuffle them into your deck. Draw 1 card for every Alien Monster you revealed this way.',
    ['Fresno Nightcrawlers.png'], s2(54, ['Cryptid', 'Alien'])),

  // ------------------------------------------------------ upgrade monsters
  u('mecha_muglu', 'Mecha-Muglu', 'muglu', 2, 1, C,
    'When you discard a card, you may pay 1 point to force your opponent to discard 2 cards.',
    ['mechaMuglu.png'], s2(1, ['Sea Monster', 'Mech'])),
  u('mothman_rose', 'Mothman: Rose', 'mothman', 1, 2, C,
    "When an opponent's monster targets this monster for an attack, flip a coin. If heads, you may select a new target for the attack. (including their own monsters)",
    ['mothmanRose.png'], s2(4, ['Cryptid'])),
  u('mothman_luna', 'Mothman: Luna', 'mothman', 2, 1, C,
    'This monster may attack your opponent directly.',
    ['mothmanLuna.png'], s2(5, ['Cryptid', 'Alien'])),
  u('mecha_snimby', 'Mecha Snimby', 'snimby', 2, 2, C,
    "If any of your Mech or Sea Monster monsters are destroyed during an opponent's turn, during your next turn, this monster may attack 1 extra time for each monster of those attributes that was destroyed.",
    ['mechasnimb.png'], s2(18, ['Sea Monster', 'Mech'])),
  u('wendigo_wretch', 'Wendigo Wretch', 'wendigo', 2, 0, C,
    'When an opponent attacks this card, they must flip a coin. If tails, they must return the attacking card to their hand.',
    ['wenditwo.png'], s2(22, ['Cryptid', 'Fiend', 'God'])),

  // ---------------------------------------------- effect / reaction / equip
  e('blood_ritual', 'Blood Ritual', U, 'Pay 1 point. Sacrifice this card; If you do, you may draw 1 card.', ['bloodRitual.png'], s2(7)),
  e('burn_away', 'Burn Away', C, 'Roll 1 D6. Target opponent must discard the result divided by 2 from the top of their deck. (Rounded up)', ['burnaway.png'], s2(15)),
  e('effect_summon', 'Effect Summon', U, 'Search your deck for an Effect card, reveal it, then add it to your hand. Shuffle after.', ['effectSummon.png'], s2(20)),
  e('cat_tastrophe', 'Cat-tastrophe', C, 'You may shuffle your hand back into your deck. If Saber Cat is on the field, an opponent must discard 1 card from their hand.', ['cattastrophe.png'], s2(26)),
  e('shortsword', 'Shortsword', C, 'The monster this card is equipped to gets +1 ATK.', ['shortsword.png'], { ...s2(27), kind: 'equip' }),
  e('bandage', 'Bandage', C, 'The monster this card is equipped to gets +1 HP.', ['bandage.png'], { ...s2(28), kind: 'equip' }),
  e('electrocute', 'ELECTROCUTE!!', R, "If an opponent would target your monster(s) with an Effect card, negate the card's effect and that player can't play any Effect cards for 3 turns. (Both your's and their's.)", ['electrocute.png'], { ...s2(29), kind: 'reaction', reaction: true }),
  e('zap', 'zap', C, 'If your monster(s) are targeted for an attack, negate the attack, and the attacking monster cannot attack on its next turn. If you control Shockfin Eel, destroy the attacking monster.', ['zap.png'], { ...s2(30), kind: 'reaction', reaction: true }),
  e('the_eye_of_the_void', 'The Eye of the Void', U, "Every card on every field is sent to their players' respective discard piles. All players lose 1 point.", ['eyevoid.png'], s2(35)),
  // Divine Judgement names no trigger, so it can also be played on your own turn (it has a script in abilities.js).
  e('divine_judgement', 'Divine Judgement', R, "Pay 3 points. Destroy every monster on target opponent's field with a sacrifice cost of 1 or more.", ['divinejudge.png'], { ...s2(37), kind: 'reaction' }),
  e('divine_rage', 'Divine Rage', R, 'Pay 3 points. If an opponent would Sacrifice Summon a Monster, destroy that Monster. That opponent discards X cards from the top of their deck, where X is equal to the Sacrifice Cost of the destroyed Monster.', ['divineRage.png'], { ...s2(40), kind: 'reaction', reaction: true }),
  e('enchanted_chicken_drumstick', 'Enchanted Chicken Drumstick', C, "When a Gremlin Monster you control takes battle damage and isn't destroyed, heal all damage done to that Monster.", ['drumstick.png'], { ...s2(49), kind: 'reaction', reaction: true }),
];

/** @type {Record<string, CardDef>} */
export const CARDS = Object.fromEntries(CARD_LIST.map((c) => [c.id, c]));

export const CARD_BACK = 'g2back.png';

/** Witch -> the sentinel that must be attacked in her place. */
export const SENTINEL_OF = { greta: 'thraxa', clair: 'nona', bonbon: 'korthus' };

/**
 * A card's types. Set 2 prints a type line ("Cryptid | Demon"); set 1 cards have
 * none, so for them (and in addition) these words in the card's name count,
 * as the set 1 cards word it ("Gremlin" in its name).
 */
// Example: "Feral Gremlin" is a Gremlin because of its name, while set 2's
// Mothman is a Cryptid because its type line says so.
const NAME_TYPES = ['Gremlin', 'Frog', 'Witch', 'Fiend', 'Greta', 'Bonbon', 'Lizard', 'Serpent'];
const TYPE_CACHE = new Map();
export function typesOf(cardId) {
  let t = TYPE_CACHE.get(cardId);
  if (!t) {
    const d = CARDS[cardId];
    t = [...new Set([...(d.types || []), ...NAME_TYPES.filter((w) => d.name.includes(w))])];
    TYPE_CACHE.set(cardId, t);
  }
  return t;
}
export const nameHas = (cardId, word) => typesOf(cardId).includes(word);
/** Reaction and Equip cards are Effect cards; upgrades are "Upgrade Monsters". */
export const isMonsterCard = (cardId) => CARDS[cardId].type !== 'effect';
