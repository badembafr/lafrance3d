# Find photos of the real place

IGN measurements give the shape, height and position of the buildings. Photos give what makes people recognize their street: colors, materials, windows, railings, lamps, ground. Look for them **before** detailing, not after.

1. **Let the tool search**: `npm run photos -- --zone <id>`. It asks Panoramax and Wikimedia Commons, downloads the useful photos, credits them in `sources.csv`, and writes `cache/photos/<id>.md`: for each building, which files to open.
2. **Open the photos of the largest street fronts first**, two or three per building. Read on them: wall material and color, number of floors and windows per floor, shutters, balconies, ground floor, roof. Then the street itself: ground, curbs, lamps, poles, fences, trees.
3. **Nothing for an important building?** Search further, by the name of the street and of the building:
   - Wikimedia Commons by name, because many photos have no coordinates;
   - Mapillary (CC BY-SA 4.0) and KartaView, in a browser;
   - town, department or heritage sites, only if the page of the photo shows a license of `docs/licenses.md`.
4. **Two sources are better than one.** Check the date: a building may have been repainted. Check that it is the right building: compare the number of floors and the neighbors.
5. **Write the proof** in the `note` of the building: `"seen on 2020-05-26_commons-90674978.jpg"`.
6. **Still nothing?** Keep the real shape with a plain facade, invent no detail, and write it in `FIDELITY.md`. `#<id>-plan`, in the game, shows where to stand to take the missing photo: anyone can take it from the street and give it to Panoramax.

**Never**: Google (Street View, Maps, Earth), a photo without a license, a screenshot of any of them. Never commit a photo. People, children and number plates on a photo are ignored: they are neither described nor rebuilt. Around a school, only what is seen from the street.
