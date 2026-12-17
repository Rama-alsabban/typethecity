// Letters that stay in the archive but never take the lead: ragged edges (outline 1.32x a smoothed
// copy), outline/inline cuts with extra holes, or 3+ stray pieces. Home and Discover skip them.
// Measured 2026-12-16; method in log.md.
export const WEAK = new Set([ "Al_boulevard_1", "Au_bar-restaurante_3", "Au_bar-restaurante_4", "Au_lapizzadelborn_2", "Au_trabajo-dig_2", "Cu_cabana_1", "Du_lapizzadelborn_1", "Du_los-domingos_1", "Il_laboratorio-de-radiactiv_2", "Iu_trabajo-dig_1", "Ju_trabajo-dig_1", "Ou_put-your-goggles-on_6", "Ru_bar-restaurante_2", "Ru_lapizzadelborn_1", "Ru_sardinhas_6", "Ru_trabajo-dig_1", "Tu_sanatorio-de-fontilles_3", "Tu_trabajo-dig_1", "Uu_d-manuel-vidri_1", "Wu_put-your-goggles-on_2" ]);
