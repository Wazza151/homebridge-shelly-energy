// Appliance names in other languages, as the English words the rest of the plugin knows ("Waschmaschine" -> "washing machine"), so what
// an appliance is doing, its time left and its tile don't depend on its being named in English. German, French, Spanish, Italian, Dutch,
// Portuguese, Swedish, Norwegian and Danish. Only for telling what it is: the name shown is always the one you gave.
// Patterns are for names in lower case without accents (plain()). Order matters: the longer or more particular name first (Danish
// "opvaskemaskine" has "vaskemaskine" in it), as each match is replaced and not looked at again.
const WORDS = [
  // not the appliance they sound like
  ['food processor', /\brobot (?:de cocina|da cucina|de cuisine|cuiseur|de cozinha)\b/],
  ['hair tool', /haartrockner|haardroger|handtrockner|\bseche-? ?(?:cheveux|mains|serviettes?)\b|\bsecadora? de (?:pelo|cabelo|manos|maos)\b|asciuga(?:capelli|mani)|\bfohn\b|harfon\b|hartork\b|harforrer\b|hartorrer\b/],
  // kitchen and laundry
  ['dishwasher', /geschirrspul(?:er|maschine)?|\bspulmaschine\b|\blave-? ?vaisselle\b|\bmachine a laver la vaisselle\b|lavavajillas|\blavaplatos\b|\blavadora de (?:platos|loza|vajilla)\b|\blavastoviglie\b|vaatwas(?:ser|machine)?|afwasmachine|\bmaquina (?:de )?lavar (?:a )?lou?[ic]c?a\b|\blava-? ?lou?[ic]c?as?\b|\bdiskmaskin|oppvaskmaskin|opvaskemaskin/],
  ['washing machine', /wasch(?:maschine|automat|trockner)|\blave-? ?linge\b|\bmachine a laver\b|\blavadora\b|\blavasecadora\b|\blavarropas\b|\blavatrice\b|\blavasciuga\b|wasmachine|was-?droogcombinatie|\bmaquina (?:de )?lavar(?: (?:a )?roupa)?\b|\blava-? ?roupas?\b|tvattmaskin|vaskemaskin/],
  ['tumble dryer', /(?:warmepumpen|kondens|abluft|wasche)?trockner\b|\bseche-? ?linge\b|\bsecadora\b|\basciugatrice\b|wasdroger|droogtrommel|\bdroger\b|\bmaquina (?:de )?secar(?: roupa)?\b|torktumlare|torketrommel|torretumbler/],
  ['fridge', /kuhlschrank|kuhltruhe|gefrier(?:schrank|truhe|fach|gerat|kombination)?|tiefkuhl(?:schrank|truhe|er)?|\brefrigerateur\b|\bfrigo\b|\bfrigorifico\b|\bfrigorifero\b|\bcongelateur\b|\bcongelador\b|\bcongelatore\b|\bnevera\b|\bheladera\b|\bkoelkast\b|\bkoel-?vries(?:kast|combinatie)?|\bvriezer\b|diepvrie(?:zer|s)|\bgeladeira\b|\barca (?:congeladora|frigorifica)\b|\bkylskap|\bkyl(?:\/|-| och )frys\b|\bfrys\b|\bfrysbox|kjoleskap|koleskab|\bfryser/],
  ['microwave', /mikrowelle|\bmicro-? ?ondes?\b|(?:\bhorno )?\bmicroondas\b|(?:\bforno )?(?:a )?\bmicroonde\b|\bmagnetron\b|mikrovagsugn|mikro(?:bolge)?ovn/],
  ['coffee machine', /\bkaffee(?:maschine|vollautomat|automat|bereiter)\b|espressomaschine|\bcafetiere\b|\bmachine a (?:cafe|expresso)\b|\bcafetera\b|\bmacchina (?:del|da|per il) caffe\b|koffie(?:zetapparaat|zetter|machine)|\bcafeteira\b|\bmaquina de cafe\b|kaffebryggare|kaffetrakter|kaffemaskin/],
  ['bread maker', /brotback(?:automat|maschine)|\bmachine a pain\b|\bpanificadora\b|\bmacchina (?:del|per il) pane\b|broodbakmachine|\bmaquina (?:de|do) pao\b|bakmaskin|brodbakmaskin|bagemaskin/],
  ['cooktop', /kochfeld|ceranfeld|\bkochplatten?\b|\b(?:elektro)?herd\b|\bplaques?(?: a induction| de cuisson| vitroceramiques?| electriques?)?\b|\b(?:placa|vitro)(?: de induccion| vitroceramica|ceramica)\b|\bplaca de inducao\b|\bpiano (?:cottura|a induzione)\b|kookplaat|\bspishall\b|\bspis\b|koketopp|platetopp|kogeplade|\bkomfyr\b/],
  ['oven', /backofen|\bfour (?:electrique|encastrable|de cuisine)\b|^(?:le )?four$|\bhorno\b|\bforno\b|\bugn\b|stekeovn/],
  ['kettle', /wasserkocher|\bbouilloire\b|\bhervidor\b|\bbollitore\b|waterkoker|\bchaleira\b|vattenkokare|vannkoker|elkedel/],
  ['toaster', /\bgrille-? ?pain\b|\btostadora?\b|\btostapane\b|broodrooster|\btorradeira\b|brodrost|brodrister/],
  ['iron', /bugeleisen|\bfer a repasser\b|\bplancha de (?:ropa|vapor)\b|\bferro da stiro\b|strijkijzer|\bferro de (?:engomar|passar)\b|strykjarn|strykejern|strygejern/],
  // heat, air and water. Before heaters: "chauffe-eau" is a cylinder
  ['heat pump', /warmepumpe|\bpompe a chaleur\b|\bbomba de calor\b|\bpompa di calore\b|warmtepomp|varmepump/],
  ['water heater', /warmwasser|\bchauffe-? ?eau\b|\bballon d'? ?eau chaude\b|\bcumulus\b|\bcalentador de agua\b|\btermo electrico\b|\bscaldabagno\b|\bscaldacqua\b|warmwater|\besquentador\b|\btermoacumulador\b|varmvatten|varmtvann|vandvarmer/],
  ['air con', /klima(?:anlage|gerat|anlegg|anlaeg)|\bclimatis(?:eur|ation)\b|\baire acondicionado\b|\bclimatizzatore\b|\bcondizionatore\b|\bairco\b|\bar condicionado\b|luftkonditioner/],
  ['dehumidifier', /entfeuchter|\bdes?humidificat?d?(?:eur|or)\b|\bdeumidificatore\b|ontvochtiger|\bdesumidificador\b|avfuktare|avfukter|affugter/],
  ['humidifier', /befeuchter|\bhumidificat?d?(?:eur|or)\b|\bumidificatore\b|bevochtiger|\bumidificador\b|luftfuktare|luftfukter|luftbefugter/],
  ['air purifier', /luftreiniger|\bpurificat?d?(?:eur|or)e?\b|luchtreiniger|luftrenare|luftrenser/],
  ['heater', /heizung|heiz(?:lufter|korper|strahler|gerat)|\bradiateur\b|\bchauffage\b|\bcalefactor\b|\bcalefaccion\b|\bradiador\b|\bstufa\b|\btermosifone\b|\briscaldamento\b|verwarming|\bkachel\b|\baquecedor\b|varmeovn|panelovn|varmeelement/],
  ['fan', /ventilator\b|\bventilateur\b|\bventilador\b|\bventilatore\b|\b(?:bords|tak)?flakt\b|\b(?:bord|tak)?vifte\b/],
  // car, screens
  ['ev charger', /ladestation|\be-? ?auto\b|elektroauto|\bborne de recharge\b|\bvoiture electrique\b|\bcargador (?:de |del )?coche\b|\bcoche electrico\b|\bauto elettrica\b|\bcolonnina\b|laadpaal|\belektrische auto\b|\bcarro eletrico\b|\belbil\b|elbilladd|elbillad|laddbox|ladeboks|\bbillader\b/],
  ['tv', /fernseher|\btelevis(?:eur|or|ore|ie|ao|ion)\b|\bfjernsyn\b/],
  ['computer', /\bordinateur\b|\bordenador\b|\bcomputador\b|\bdatamaskin\b|\bdator\b/],
  // last, as what comes before one says whose light it is
  ['light', /(?:licht|lampen?|leuchten?|beleuchtung|verlichting|belysning)\b|\blumieres?\b|\beclairage\b|\bluz\b|\bluces?\b(?!')|\blamparas?\b|\bluci\b|\blampad[ae]\b|\bcandeeiro\b|\bilumina(?:cao|cion)\b|\billuminazione\b|\blampor\b|lampa\b|(?:tak|ute|kjokken|kokken)lys\b/],
]

/** Lower case, without accents or other marks: "Kühlschrank" -> "kuhlschrank", "Kjøleskap" -> "kjoleskap". */
export function plain(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[øö]/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/’/g, '\'')
    .normalize('NFD')
    .replace(/[\u0300-\u036F]/g, '')
}

const seen = new Map()
/** An appliance's name with what it is in English, in lower case. */
export function english(name) {
  const key = String(name || '')
  let text = seen.get(key)
  if (text === undefined) {
    // "ue" for "ü" and so on, as typed without those keys
    text = plain(key).replace(/kuehl|spuel|waesche|waerme|heizluef|heizkoer|buegel|kjoele|koeleskab|foehn/g, x => x.replace(/([aou])e/, '$1'))
    for (const [word, re] of WORDS) text = text.replace(re, ` ${word} `)
    text = text.replace(/\s+/g, ' ').trim()
    if (seen.size > 1000) {
      seen.clear()
    }
    seen.set(key, text)
  }
  return text
}
