/*
 * Discord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";
import { Button, Text } from "@webpack/common";

export const changeListeners = new Set<() => void>();
const onChange = () => changeListeners.forEach(fn => fn());

export const settings = definePluginSettings({
    enabled: {
        type: OptionType.BOOLEAN,
        description: "Activer la modification de la voix dans les appels vocaux",
        default: true,
        onChange
    },
    pitch: {
        type: OptionType.SLIDER,
        description: "Hauteur de la voix (négatif = plus grave, positif = plus aigu)",
        markers: [-12, -9, -6, -3, 0, 3, 6, 9, 12],
        default: 0,
        stickToMarkers: false,
        onChange
    },
    ringMod: {
        type: OptionType.BOOLEAN,
        description: "Effet robot (modulation en anneau)",
        default: false,
        onChange
    },
    distortion: {
        type: OptionType.BOOLEAN,
        description: "Effet voix rauque / monstre (distorsion légère)",
        default: false,
        onChange
    },
    hearSelf: {
        type: OptionType.BOOLEAN,
        description: "M'entendre moi-même avec l'effet appliqué (utilise un casque, sinon risque d'écho/Larsen)",
        default: false,
        onChange
    },
    presets: {
        type: OptionType.COMPONENT,
        description: "",
        component: PresetButtons
    }
});

interface Preset {
    name: string;
    pitch: number;
    ringMod: boolean;
    distortion: boolean;
}

// Pas de voix de personnages précis (séries, jeux, acteurs) : les reproduire fidèlement demanderait
// des modèles de clonage vocal entraînés sur de vraies voix, qu'on n'a pas le droit de distribuer ici.
// À la place : des effets génériques inspirés d'archétypes, réglables ensuite avec le curseur au-dessus.
const PRESETS: Preset[] = [
    { name: "Normal", pitch: 0, ringMod: false, distortion: false },
    { name: "Aigu léger", pitch: 4, ringMod: false, distortion: false },
    { name: "Aigu fort", pitch: 9, ringMod: false, distortion: false },
    { name: "Écureuil", pitch: 12, ringMod: false, distortion: false },
    { name: "Grave léger", pitch: -4, ringMod: false, distortion: false },
    { name: "Grave fort", pitch: -9, ringMod: false, distortion: false },
    { name: "Robot", pitch: 0, ringMod: true, distortion: false },
    { name: "Monstre", pitch: -7, ringMod: false, distortion: true },
    { name: "Alien", pitch: 5, ringMod: true, distortion: false }
];

function PresetButtons() {
    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "8px" }}>
            <Text variant="text-xs/normal">Choisis un point de départ, puis ajuste le curseur de hauteur au-dessus si besoin.</Text>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                {PRESETS.map(p => (
                    <Button
                        key={p.name}
                        size={Button.Sizes.SMALL}
                        color={Button.Colors.PRIMARY}
                        onClick={() => {
                            settings.store.pitch = p.pitch;
                            settings.store.ringMod = p.ringMod;
                            settings.store.distortion = p.distortion;
                            onChange();
                        }}
                    >{p.name}</Button>
                ))}
            </div>
        </div>
    );
}
