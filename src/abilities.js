// Card scripts: what each card DOES, for the cards simple enough to describe in
// a few lines.
//
// docs/05-how-cards-work.md explains every kind of ability with a worked
// example, and has a table of everything a script can do.
//
// HOW TO READ A SCRIPT
// --------------------
// Scripts are grouped by when they happen. The key is the card's id from cards.js:
//
//   ON_SUMMON     the card says "Summon: ..."            (g, monster, player, info)
//   ON_ATTACK     "When this monster attacks ..."        (g, monster, player, atk)
//   ON_DESTROYED  "When this monster is destroyed ..."   (g, monster, player, cause)
//   EFFECTS       Effect cards played from the hand      resolve(g, player, card)
//
// g is the Game, and gives you everything a script needs:
//
//   yield* g.confirm(p, 'question?')              ask Yes / No
//   yield* g.targetMonster(p, 'which?', list)     let p pick a monster (may be null)
//   yield* g.choosePlayer(p, 'who?', list)        let p pick a player
//   g.flip(p) / g.roll(p)                         coin (true = heads) / six-sided die
//   g.draw(p, n)  g.mill(p, n)  g.discardFromHand(p, card)
//   g.gainAtk(m, n)   m.hpMod += n                change attack / maximum health
//   yield* g.dealDamage(m, n, { kind: 'effect' })
//   yield* g.destroy(m, { kind: 'effect', direct: true })
//   yield* g.gainPoints(p, n, 'why')   yield* g.losePoints(p, n, 'why')
//   g.emit('info', 'text for the game log')
//   g.monstersOf(p)  g.allMonsters()  g.opponents(p)
//
// Anything that asks a player a question, or might destroy something, must be
// called with "yield*" (see the top of engine.js for why).
//
// An Effect card may also have playable(g, player, card). It returns false when
// playing the card would do nothing, so the card is not offered.
//
// NOT EVERYTHING IS HERE
// ----------------------
// An ability that changes how a step of the game works lives in engine.js, next
// to that step. Search engine.js for the card's id. That covers: sentinels and
// redirects, anything that reacts to being targeted or damaged, auras and extra
// attacks, activated abilities (Clair, Glorp, ...), Upgrade Monsters, and every
// Reaction card.

import { nameHas, typesOf } from './cards.js';

// ----------------------------------------------------------------- "Summon:"
/** (g, monster, controller, info) */
export const ON_SUMMON = {
  *wizard_teddy(g, m, p) {
    const unique = new Set(g.monstersOf(p).map((x) => x.cardId)).size;
    yield* g.gainPoints(p, unique, 'Wizard Teddy');
  },
  *saber_cat(g, m, p) {
    if (yield* g.confirm(p, 'Saber Cat: shuffle your deck and draw 1 card?')) {
      g.shuffle(p);
      g.draw(p, 1);
    }
  },
  *skuldug(g, m, p) {
    const heads = g.flip(p);
    const t = yield* g.targetMonster(p, `Skuldug: which monster ${heads ? 'gains +1' : 'loses 1'} ATK?`, g.allMonsters());
    if (t) {
      g.gainAtk(t, heads ? 1 : -1);
      g.emit('info', `Skuldug: ${g.cardName(t)} ${heads ? 'gains +1' : 'loses 1'} ATK`, { iid: t.iid });
    }
  },
  *shriek_flower(g, m, p) {
    const t = yield* g.targetMonster(p, "Shriek Flower: which opposing monster can't attack next turn?", g.opponents(p).flatMap((o) => g.monstersOf(o)));
    if (t) {
      g.setCantAttack(t, 1);
      g.emit('info', `Shriek Flower: ${g.cardName(t)} can't attack next turn`, { iid: t.iid });
    }
  },
  *the_reaper(g, m, p) {
    const n = p.discard.filter((c) => g.def(c).type !== 'effect').length; // Upgrade Monsters count
    if (n === 0) return;
    g.emit('info', `The Reaper deals ${n} damage to each opposing monster`);
    for (const t of g.opponents(p).flatMap((o) => g.monstersOf(o))) {
      yield* g.dealDamage(t, n, { kind: 'effect' });
    }
  },
  *psy_witch(g, m, p) {
    const n = g.monstersOf(p).filter((x) => x !== m && nameHas(x.cardId, 'Witch')).length;
    yield* g.gainPoints(p, n, 'Psy Witch');
  },
  *mad_science_gremlin(g, m, p) {
    const t = yield* g.targetMonster(p, 'Mad Science Gremlin: send which monster to the bottom of its deck?', g.allMonsters());
    if (t) yield* g.removeFromField(t, 'deckBottom');
  },
  *fyndrim(g, m, p, info) {
    if ((info.fiendsSacrificed || 0) >= 2) {
      g.gainAtk(m, 2);
      m.hpMod += 2;
      g.emit('info', 'Fyndrim gains +2 ATK +2 HP (2 Fiends sacrificed)', { iid: m.iid });
    }
  },
  *feral_gremlin(g, m, p) {
    const t = yield* g.targetMonster(p, 'Feral Gremlin: deal 1 damage to which non-Gremlin monster?', g.allMonsters().filter((x) => !g.isGremlin(x)));
    if (t) yield* g.dealDamage(t, 1, { kind: 'effect' });
  },
  *faerie_swarm(g, m) {
    m.counters = 3;
  },
  *egewyrm(g, m, p) {
    if (!g.flip(p)) return;
    const t = yield* g.targetMonster(p, "Egewyrm: return which monster to its owner's hand?", g.allMonsters());
    if (t) yield* g.removeFromField(t, 'hand');
  },
  *bullet(g, m, p) {
    const n = g.monstersOf(p).filter((x) => nameHas(x.cardId, 'Bonbon')).length; // counts itself
    g.gainAtk(m, 2 * n);
    m.hpMod += n;
    g.emit('info', `Bullet gains +${2 * n} ATK +${n} HP`, { iid: m.iid });
  },
  *mothman(g, m, p) {
    if (!g.flip(p)) return;
    const t = yield* g.targetMonster(p, "Mothman: return which monster to its owner's hand?", g.allMonsters());
    if (t) yield* g.removeFromField(t, 'hand');
  },
  *fresno_nightcrawlers(g, m, p) {
    const aliens = p.hand.filter((c) => typesOf(c.cardId).includes('Alien'));
    if (!aliens.length) return;
    let picks;
    if (aliens.length === 1) {
      picks = (yield* g.confirm(p, `Fresno Nightcrawlers: reveal ${g.cardName(aliens[0])}, shuffle it into your deck and draw 1 card?`)) ? aliens : [];
    } else {
      picks = yield* g.choose(p, 'Fresno Nightcrawlers: reveal Alien monsters to shuffle into your deck (draw 1 card for each)', g.cardOptions(aliens), { min: 0, max: aliens.length, kind: 'cards' });
    }
    if (!picks.length) return;
    for (const c of picks) {
      p.hand.splice(p.hand.indexOf(c), 1);
      p.deck.push(c);
    }
    g.emit('reveal', `${p.name} reveals ${picks.map((c) => g.cardName(c)).join(', ')} and shuffles ${picks.length > 1 ? 'them' : 'it'} into their deck`, { player: p.id });
    g.shuffle(p);
    g.draw(p, picks.length);
  },
  *wyrm_of_apep(g, m, p) {
    for (const c of p.hand.slice()) g.discardFromHand(p, c);
    g.draw(p, 3);
  },
  *forfalgandr(g, m) {
    const n = g.state.destroyedThisTurn;
    g.gainAtk(m, n);
    m.hpMod += n;
    g.emit('info', `Forfalgandr gains +${n} ATK +${n} HP`, { iid: m.iid });
  },
};

// ------------------------------------------------ "When this monster attacks"
/** (g, attacker, controller, atk) - runs when the attack is declared */
export const ON_ATTACK = {
  *roastiserie(g) {
    for (const q of g.alive()) g.mill(q, 1);
  },
  *battle_pigeon(g, m, p) {
    if ((yield* g.confirm(p, 'Battle Pigeon: flip a coin for +1 ATK this turn?')) && g.flip(p)) {
      g.gainAtk(m, 1, true);
    }
  },
  *axol_45(g, m, p) {
    // Rolled on its first attack each turn only; otherwise it would chain forever.
    if (m.usedTurn.axol === g.state.turn) return;
    m.usedTurn.axol = g.state.turn;
    m.extraAttacks += g.roll(p);
  },
  *spudnik(g, m, p, atk) {
    atk.spudnikFlip = yield* g.confirm(p, 'Spudnik: flip it face down after this attack (removed from the game until your next turn)?');
  },
  *solgorath(g, m, p, atk) {
    if (atk.direct) {
      g.gainAtk(m, 1);
      g.emit('info', 'Solgorath gains +1 ATK', { iid: m.iid });
    }
  },
};

// --------------------------------------------- "When this monster is destroyed"
/** (g, deadMonster, controller, cause) - the card is already in the discard pile */
export const ON_DESTROYED = {
  *axolotitan(g, m, p) {
    yield* reviveByName(g, p, 'salamicro', 'Axolotitan: play a Salamicro from your hand or discard pile?');
  },
  *salamicro(g, m, p) {
    yield* reviveByName(g, p, 'axolotitan', 'Salamicro: summon Axolotitan from your hand or discard pile?');
  },
  *bomb_turtle(g, m, p) {
    const t = yield* g.choosePlayer(p, 'Bomb Turtle: which player loses 1 point?', g.alive());
    if (t) yield* g.losePoints(t, 1, 'Bomb Turtle');
  },
  *bomblin(g, m, p, cause) {
    if (!cause || cause.kind !== 'combat') return;
    const ap = g.P(cause.attacker.owner);
    if (ap === p || ap.eliminated) return;
    const mons = g.monstersOf(ap);
    let lose = true;
    if (mons.length) {
      [lose] = yield* g.choose(ap, 'Bomblin: lose 1 point, or discard 1 monster from your field?', [{ label: 'Lose 1 point', value: true }, { label: 'Discard a monster from my field', value: false }]);
    }
    if (lose) {
      yield* g.losePoints(ap, 1, 'Bomblin');
    } else {
      const t = yield* g.chooseOne(ap, 'Bomblin: discard which of your monsters?', g.monsterOptions(mons), 'target');
      if (t) yield* g.removeFromField(t, 'discard', 'is discarded');
    }
  },
  *armored_gremlin(g, m, p) {
    const t = yield* g.targetMonster(p, 'Armored Gremlin: which monster gains 1 HP?', g.allMonsters());
    if (t) {
      t.hpMod += 1;
      g.emit('info', `Armored Gremlin: ${g.cardName(t)} gains 1 HP`, { iid: t.iid });
    }
  },
};

// Shared by Axolotitan and Salamicro: offer to put the named monster into play
// from the hand or discard pile. Creator ruling: no cost is paid for this.
function* reviveByName(g, p, cardId, prompt) {
  const opts = [];
  const inHand = p.hand.find((c) => c.cardId === cardId);
  const inDiscard = p.discard.find((c) => c.cardId === cardId);
  if (inHand) opts.push({ label: 'From hand', value: { zone: p.hand, c: inHand } });
  if (inDiscard) opts.push({ label: 'From discard pile', value: { zone: p.discard, c: inDiscard } });
  if (!opts.length || !g.canSummon(p)) return;
  opts.push({ label: 'No', value: null });
  const [pick] = yield* g.choose(p, prompt, opts, { kind: 'confirm' });
  if (!pick) return;
  pick.zone.splice(pick.zone.indexOf(pick.c), 1);
  yield* g.summon(p, pick.c);
}

// ------------------------------------------------------------- Effect cards
// resolve(g, player, card): `player` is whoever ends up playing the effect (Bug can steal it).
// playable(g, player, card): optional; hides plays that could not do anything.
// Reaction cards (Split The Bill, Self Defense Ducky, Effect Shield, Deflect,
// Bounce Back, EXPLODE!!) are resolved by the engine step that offers them.
export const EFFECTS = {
  bonbons_wand: {
    // Needs something other than a Wand to end the chain on (two Wands must not vouch for each other).
    playable: (g, p, card) => p.discard.some((c) => c !== card && c.cardId !== 'bonbons_wand' && g.proactiveEffectPlayable(p, c)),
    *resolve(g, p) {
      const cands = p.discard.filter((c) => g.proactiveEffectPlayable(p, c));
      const c = yield* g.chooseOne(p, "Bonbon's Wand: play which Effect card from your discard pile?", g.cardOptions(cands), 'cards');
      if (c) yield* g.playEffect(p, c);
    },
  },
  tsunami: {
    *resolve(g) {
      for (const m of g.allMonsters().filter((x) => !g.noCost(x) && g.sacCost(x) < 2 && !g.immune(x))) {
        yield* g.removeFromField(m, 'hand', 'is washed back');
      }
      yield* g.losePointsMulti(g.alive(), 1, 'Tsunami');
    },
  },
  timetwister: {
    *resolve(g, p) {
      if (g.flip(p)) {
        p.timetwister = true;
        g.emit('info', `Timetwister: ${p.name}'s monsters may attack twice this turn`);
      }
    },
  },
  temporary_truce: {
    *resolve(g) {
      for (const q of g.alive()) q.truceNext = true;
      g.emit('info', 'Temporary Truce: no player may attack on their next turn');
    },
  },
  tax_cut: {
    *resolve(g, p) {
      p.taxCut += 1;
    },
  },
  soul_jar: {
    *resolve(g, p) {
      p.soulJar += 1;
    },
  },
  reapers_scythe: {
    playable: (g, p) => g.opponents(p).some((o) => o.hand.length > 0),
    *resolve(g, p) {
      const o = yield* g.choosePlayer(p, "Reaper's Scythe: discard from whose hand?", g.opponents(p).filter((x) => x.hand.length > 0));
      if (!o) return;
      g.discardFromHand(o, g.rng.pick(o.hand));
      yield* g.gainPoints(p, 1, "Reaper's Scythe");
    },
  },
  roadblock: {
    *resolve(g, p) {
      const t = yield* g.choosePlayer(p, 'Roadblock: which player cannot play Effect cards on their next turn?', [...g.opponents(p), p]);
      if (t) {
        t.roadblockNext = true;
        g.emit('info', `Roadblock: ${t.name} cannot play Effect cards on their next turn`, { player: t.id });
      }
    },
  },
  retreat_order: {
    playable: (g, p) => g.monstersOf(p).length > 0,
    *resolve(g, p) {
      const m = yield* g.chooseOne(p, 'Retreat Order: return which of your monsters to your hand?', g.monsterOptions(g.monstersOf(p)), 'target');
      if (m) yield* g.removeFromField(m, 'hand', 'retreats');
    },
  },
  fiendish_relic_mask: {
    playable: (g) => g.allMonsters().some((m) => !g.immune(m)),
    *resolve(g, p) {
      const t = yield* g.targetMonster(p, 'Fiendish Relic Mask: which monster becomes a Fiend with +1 ATK +1 HP?', g.allMonsters());
      if (t) {
        t.fiend = true;
        g.gainAtk(t, 1);
        t.hpMod += 1;
      }
    },
  },
  meditation: {
    playable: (g, p, card) => p.hand.some((c) => c !== card),
    *resolve(g, p) {
      const c = yield* g.chooseOne(p, 'Meditation: discard which card?', g.cardOptions(p.hand), 'cards');
      if (!c) return;
      g.discardFromHand(p, c);
      yield* g.gainPoints(p, 1, 'Meditation');
    },
  },
  hailstorm: {
    *resolve(g) {
      // Creator ruling: the lost HP is damage, so survivors heal at the end of the turn.
      g.emit('info', 'Hailstorm: every monster takes 1 damage');
      for (const m of g.allMonsters()) {
        if (g.onField(m) && !g.immune(m)) yield* g.dealDamage(m, 1, { kind: 'effect' });
      }
      yield* g.checkDeaths();
    },
  },
  gretas_wand: {
    playable: (g, p) => g.monstersOf(p).some((m) => m.cardId === 'greta'),
    *resolve(g, p) {
      for (const m of g.monstersOf(p).filter((x) => x.cardId === 'greta')) {
        g.gainAtk(m, 1);
        m.hpMod += 1;
      }
    },
  },
  forbidden_power: {
    playable: (g, p) => g.monstersOf(p).some((m) => m.atkGainPerm + m.atkGainTemp > 0),
    *resolve(g, p) {
      for (const m of g.monstersOf(p)) {
        const perm = m.atkGainPerm, temp = m.atkGainTemp;
        if (perm) g.gainAtk(m, perm);
        if (temp) g.gainAtk(m, temp, true);
        if (perm + temp) g.emit('info', `Forbidden Power: ${g.cardName(m)} gains another +${perm + temp} ATK`, { iid: m.iid });
      }
    },
  },
  clairs_wand: {
    playable: (g, p) => g.opponents(p).some((o) => g.monstersOf(o).length > 0),
    *resolve(g, p) {
      const o = yield* g.choosePlayer(p, "Clair's Wand: use which opponent's monsters as sacrifices?", g.opponents(p));
      if (o) p.clairWand.push(o.id);
    },
  },
  clairvoyance: {
    playable: (g, p) => g.opponents(p).some((o) => o.hand.length > 0),
    *resolve(g, p) {
      const o = yield* g.choosePlayer(p, 'Clairvoyance: which opponent reveals a card?', g.opponents(p).filter((x) => x.hand.length > 0));
      if (!o) return;
      const c = g.rng.pick(o.hand);
      g.emit('reveal', `${o.name} reveals ${g.cardName(c)} from their hand`, { player: o.id, cardId: c.cardId, iid: c.iid });
    },
  },
  balthoss_spear: {
    playable: (g, p) => g.monstersOf(p).some((m) => g.isGremlin(m)),
    *resolve(g, p) {
      p.spear = true;
    },
  },
  cutlass: {
    playable: (g) => g.allMonsters().some((m) => !g.immune(m)),
    *resolve(g, p) {
      const t = yield* g.targetMonster(p, 'Cutlass: which monster gains +1 ATK?', g.allMonsters());
      if (t) g.gainAtk(t, 1);
    },
  },
  // ------------------------------------------------------------------ set 2
  blood_ritual: {
    playable: (g, p) => g.canPay(p, 1),
    *resolve(g, p) {
      if (!g.canPay(p, 1)) return;
      g.payPoints(p, 1, 'Blood Ritual');
      if (p.deck.length && (yield* g.confirm(p, 'Blood Ritual: draw 1 card?'))) g.draw(p, 1);
    },
  },
  burn_away: {
    *resolve(g, p) {
      const o = yield* g.choosePlayer(p, "Burn Away: whose deck?", g.opponents(p));
      if (!o) return;
      const n = Math.ceil(g.roll(p) / 2);
      g.emit('info', `Burn Away: ${o.name} discards ${n} card${n > 1 ? 's' : ''} from the top of their deck`, { player: o.id });
      g.mill(o, n);
    },
  },
  effect_summon: {
    playable: (g, p) => p.deck.length > 0,
    *resolve(g, p) {
      const seen = new Set();
      const cands = p.deck.filter((c) => g.def(c).type === 'effect' && !seen.has(c.cardId) && seen.add(c.cardId));
      const pick = yield* g.chooseOne(p, 'Effect Summon: add which Effect card to your hand?', g.cardOptions(cands), 'cards');
      if (pick) {
        p.deck.splice(p.deck.indexOf(pick), 1);
        p.hand.push(pick);
        g.emit('reveal', `${p.name} reveals ${g.cardName(pick)} and adds it to their hand`, { player: p.id, cardId: pick.cardId });
      } else {
        g.emit('info', `${p.name} finds no Effect card in their deck`, { player: p.id });
      }
      g.shuffle(p);
    },
  },
  cat_tastrophe: {
    playable: (g, p, card) => p.hand.some((c) => c !== card) || (g.allMonsters().some((m) => m.cardId === 'saber_cat') && g.opponents(p).some((o) => o.hand.length > 0)),
    *resolve(g, p) {
      if (p.hand.length && (yield* g.confirm(p, 'Cat-tastrophe: shuffle your hand back into your deck?'))) {
        const n = p.hand.length;
        p.deck.push(...p.hand.splice(0));
        g.emit('info', `${p.name} shuffles their hand (${n} card${n > 1 ? 's' : ''}) into their deck`, { player: p.id });
        g.shuffle(p);
      }
      if (g.allMonsters().some((m) => m.cardId === 'saber_cat')) {
        const o = yield* g.choosePlayer(p, 'Cat-tastrophe: which opponent discards 1 card?', g.opponents(p).filter((x) => x.hand.length > 0));
        if (o) yield* g.forceDiscard(o, 1, 'Cat-tastrophe');
      }
    },
  },
  the_eye_of_the_void: {
    *resolve(g) {
      // Sent to the discard pile, not destroyed: no points are lost for the monsters and nothing triggers.
      for (const q of g.alive()) {
        for (const m of q.field.slice()) {
          if (g.immune(m)) continue;
          q.field.splice(q.field.indexOf(m), 1);
          g.moveOff(m, 'discard');
        }
      }
      g.emit('info', 'The Eye of the Void: every card on every field is sent to the discard pile');
      yield* g.losePointsMulti(g.alive(), 1, 'The Eye of the Void');
    },
  },
  shortsword: {
    playable: (g) => g.allMonsters().some((m) => !g.immune(m)),
    *resolve(g, p, card) {
      const t = yield* g.targetMonster(p, 'Shortsword: equip which monster? (+1 ATK)', g.allMonsters());
      if (t) {
        g.attach(t, card);
        g.emit('info', `Shortsword is equipped to ${g.cardName(t)} (+1 ATK)`, { iid: t.iid });
      }
    },
  },
  bandage: {
    playable: (g) => g.allMonsters().some((m) => !g.immune(m)),
    *resolve(g, p, card) {
      const t = yield* g.targetMonster(p, 'Bandage: equip which monster? (+1 HP)', g.allMonsters());
      if (t) {
        g.attach(t, card);
        g.emit('info', `Bandage is equipped to ${g.cardName(t)} (+1 HP)`, { iid: t.iid });
      }
    },
  },
  divine_judgement: {
    playable: (g, p) => g.canPay(p, 3) && g.opponents(p).some((o) => g.monstersOf(o).some((m) => g.sacCost(m) >= 1)),
    *resolve(g, p) {
      if (!g.canPay(p, 3)) return;
      const o = yield* g.choosePlayer(p, "Divine Judgement: destroy which opponent's monsters?", g.opponents(p).filter((x) => g.monstersOf(x).some((m) => g.sacCost(m) >= 1)));
      if (!o) return;
      g.payPoints(p, 3, 'Divine Judgement');
      for (const m of g.monstersOf(o).filter((x) => g.sacCost(x) >= 1)) yield* g.destroy(m, { kind: 'effect', direct: true });
    },
  },
};

