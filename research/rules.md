# Commander rules

- Format: Commander only. Retrieved: 2026-12-26.
- Everything here is a **rule** with high confidence unless marked otherwise. Source IDs are in [sources.md](sources.md).
- Values and card lists live in [config/commander.json](config/commander.json).

## Deck construction (S01, rule 903.5)

- Exactly 100 cards, including commanders. No sideboard.
- One copy of each card by English name, except basic lands. Cards with interchangeable names count as the same card (201.3b).
- Some cards set their own copy limit, such as Relentless Rats (any number) or Nazgûl (nine).
- Every color in a card's identity must be in the commanders' combined identity.
- A land with a basic land type must only produce colors within that identity, even if no mana symbol is printed on it.
- The commander itself can change these rules (903.5e). See Rulebreaker below.

## Color identity (S01, rule 903.4)

- Counts mana symbols in the cost and rules text, color indicators, and color-defining abilities.
- Includes back faces and alternative characteristics such as adventures. Ignores reminder text.
- A hybrid symbol counts as **all** of its colors. Wizards considered loosening this and announced no change on 2026-02-09 (S05).
- Clara Oswald, The Prismatic Piper and Faceless One take a color chosen by the player, so that choice must be saved with the deck.

## Who can be a commander (S01, rule 903.3)

A legendary card that is one of:

- a creature
- a Vehicle
- a Spacecraft with a power/toughness box
- any card whose text says it can be your commander

Consequences:

- The Eternity Elevator and Deep Space 9 are legendary Spacecraft with no power in the catalog, so they do not qualify.
- Ashaya's Enduring Bond is a legal legendary sorcery that does. Checking only for legendary creatures would be wrong.

## Two commanders (S01, rule 702.124)

| Ability             | Valid partner                                                      |
| ------------------- | ------------------------------------------------------------------ |
| Partner             | Another card with plain partner                                    |
| Partner—[text]      | A card with the same partner—[text] ability                        |
| Partner with [name] | The named card, which must name this one                           |
| Choose a Background | A legendary Background enchantment                                 |
| Doctor's companion  | A legendary Time Lord Doctor creature with no other creature types |

Different kinds cannot be mixed, and there are never more than two commanders. A Background cannot lead a deck alone unless it qualifies some other way. Color identities combine; commander tax and commander damage are tracked separately.

## Rulebreaker commanders (S01, rule 903.5e)

These commanders change deck construction itself. The catalog has 8 legal ones. For example:

- Seluma, Light of Aysen allows Angels of any color identity and any basic lands.
- Grizzlegom, Hurloon Hero allows any lands.
- Whtz, the Bibliophile removes the maximum deck size.

So deck size, color identity and card eligibility must be computed from the commander, not hard-coded. Each Rulebreaker needs its own tested rule. An unrecognized one must be reported as unsupported, never guessed.

## Companions (S01, rule 702.139)

A companion starts outside the game, so it is not one of the 100 cards. Its condition applies to the starting deck, including the commander. Lutri, the Spellchaser is banned as a companion only (S03) and is legal in the deck or as a commander.

The nine other legal companions are checked by the validator. Details from the rulings on each card (S06) and the rules (S01):

- `{X}` counts as 0 in mana values, and 0 is even.
- Jegantha compares exact symbols, so `{X}{X}` fails. Symbols on both halves of a split card count together (709.4b).
- Kaheera, Lurrus and Zirda only look at some cards. Noncreature cards, or instants and sorceries, may be anything.
- Umori needs one card type that every nonland card has.
- Zirda counts abilities written with a colon, the keywords the rules define as activated abilities, and the mana ability of basic land types. Abilities a card gives to something else do not count. "Max speed" abilities (702.178) are left for the player to judge.
- Yorion can never be a companion in a 100-card deck. Whtz, the Bibliophile removes the maximum, so a Whtz deck of 120 or more cards qualifies. That is our reading: the ruling is older than Whtz.

## Banned cards (S03)

The official list names 40 individual cards, plus three groups: Conspiracy cards, ante cards, and cards banned in all formats for offensive content. Griselbrand and Sylvan Primordial were unbanned on 2026-12-14.

## Opening hands and draws (S01, rules 103.5, 103.8)

For the simulator, in games of three or more players:

- The first mulligan is free. Each later one puts one more card on the bottom.
- Nobody skips their first draw. In a two-player game, the starting player does.

## Brackets (S02, S04)

Brackets are optional **guidance**, still in beta, and separate from legality.

| Bracket         | Turns before losing | Game Changers                           | Intends multiple extra turns | Intentional two-card combos | Mass land denial |
| --------------- | ------------------- | --------------------------------------- | ---------------------------- | --------------------------- | ---------------- |
| 1 Exhibition    | About 9             | 0                                       | No                           | No                          | No               |
| 2 Battlecruiser | About 8             | 0                                       | No                           | No                          | No               |
| 3 Clash         | About 7             | Up to 3, no permanent fast mana         | No                           | No                          | No               |
| 4 High-Power    | About 5             | Up to 6, of which 3 permanent fast mana | Yes                          | Yes                         | No               |
| 5 Unlimited     | Not stated          | Any                                     | Yes                          | Yes                         | Yes              |

- There are 59 Game Changers. Sol Ring is not one.
- Wizards says a card checklist cannot place a deck. The app should report "fits the Bracket 3 guidelines", not "is Bracket 3".
- Extra turns and combos depend on intent, so ask the player. Wizards' rule of thumb is at most one extra-turn card in brackets 1 to 3.
- Bracket 5 now includes cEDH but is not limited to it.
- Older articles use different names and limits. Advice from before 2026-12-14 needs translating.
- The next scheduled Wizards updates are 2027-03-08, 06-21, 10-04 and 12-13.

## Cross-checks (measured, S06 bulk data of 2026-12-26)

| Check                                          | Result                                                                                                     |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Official Game Changers against Scryfall's flag | All 59 match                                                                                               |
| Official named bans against Scryfall           | All 40 match; Scryfall lists 41 more, consistent with the three banned groups but not checked card by card |

Tergrid and Erayo appear under their full two-faced names in Scryfall, so match on Oracle ID, not name.

## Not settled

- How bracket limits treat Game Changers used as commanders is not addressed in the text we read. **Hypothesis:** they count like any other card.
- Scryfall marks some unreleased cards as legal. Six had future release dates. Decide whether to allow, warn or block.
- Interchangeable names still need a data source.
