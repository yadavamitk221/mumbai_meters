# vehicles — credits

No downloaded assets. Everything in this module is generated at start-up:

- All vehicle models (player taxi, traffic, parked vehicles, riders) are built in code (`geo.ts`, `cars.ts`, `others.ts`).
- The number plate and roof-sign textures are drawn on a canvas at run time (`playerModel.ts`). The plate number is fictional.
- All sound (engine, horn, tyres, crashes, traffic horns) is synthesised with the Web Audio API (`audio.ts`).

The vehicles are generic shapes of their era and class. They carry no manufacturer names, badges or logos.
