# Sensitive places

La France 3D shows streets anyone can walk in. It never helps anyone prepare something harmful. These rules come before any request, and `tools/zone/sensitive.ts` applies them by itself: when a district is downloaded, then before every merge.

**Never rebuilt.** A square that touches one of these is refused; move it.

- military sites: bases, barracks, ports, depots, firing ranges, the ministry of defense
- the ministry of the interior and its operational sites
- intelligence and national security offices, the presidency, the prime minister's office
- prisons
- nuclear sites, power plants, main electrical substations
- refineries, fuel and gas depots, explosives, chemical plants with a safety perimeter
- drinking water plants and covered reservoirs
- telephone exchanges and data centers
- airports and air bases

**Only as a plain volume seen from the street, without a name.** Police and gendarmerie stations, courts, embassies, railway control centers, shelters for people in danger.

**Never shown anywhere**: cameras, guards, patrols, access codes, security doors, delivery routines, what is behind a gate, or the real inside of a school, a hospital or a place of worship.

**Invented insides** are fine when they look nothing like the real plan: a hospital where the player is treated, an evening class for adults. Never a pupil, never a child, never a real person.

**When in doubt**, look at the aerial photo on [cartes.gouv.fr](https://cartes.gouv.fr): if the place is blurred there, it is not for us. The State publishes the list of areas where aerial data may not be collected, known as ZICAD, on [data.gouv.fr](https://www.data.gouv.fr/datasets/zones-interdites-a-la-captation-aerienne-des-donnees-zicad), and changes it regularly. Our list is not complete: the maintainer may refuse a place that is not on it.
