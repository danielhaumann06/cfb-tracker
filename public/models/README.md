# fighter.glb

3D mannequin + animations used by the playoff fight replay
(`components/fight/arenaScene.ts`).

Source: "Universal Animation Library" (standard/free edition) by Quaternius,
https://quaternius.com — licensed **CC0 1.0** (public domain), via
https://github.com/J-Ponzo/gltf-universal-animation-library.

Trimmed with glTF-Transform to the clips the replay uses (Idle_Loop,
Punch_Enter, Punch_Jab, Punch_Cross, Hit_Chest, Hit_Head, Death01,
Dance_Loop, Spell_Simple_Enter, Spell_Simple_Shoot, Jump_Start, Jump_Loop,
Jump_Land). Positions are left unquantized on purpose: the costume shader
in arenaScene.ts paints the gi, belt, wraps and skin by bind-pose position
in meters.

The fighters' look (gi, headband, hair, gloves) and team colors/logos are
all added at runtime.
