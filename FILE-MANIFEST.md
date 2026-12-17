# Zoznam súborov – v0.12.0-alpha.4 (zmeny oproti v0.11.0-alpha.3)

## Nové súbory
- public/EVY-Predloha-importu-sprievodky.xlsx – predloha importu sprievodky
- src/lib/templateVersion.ts, src/lib/templateVersion.test.ts – verzie šablón
- src/lib/traveler.ts, src/lib/travelerImport.ts, src/lib/travelerEdit.ts, src/lib/traveler.test.ts – sprievodka (logika, import, editor, testy)
- src/services/travelerImport.ts – čítanie Excelu sprievodky
- src/pages/Travelers.tsx – správa a editor šablón sprievodiek (TPV)
- src/pages/TravelerPage.tsx – sprievodka v súprave a jej tlač

## Zmenené súbory
- firestore.rules – templates/{id}/versions, travelerTemplates, trainsets/{id}/travelers
- package.json – verzia; CHANGELOG.md, FILE-MANIFEST.md, README.md
- src/App.tsx, src/types.ts, src/repository.ts, src/styles.css
- src/components/Field.tsx
- src/lib/permissions.ts, protocolLogic.ts, tasks.ts
- src/pages/PrintView.tsx, ProtocolPage.tsx, SetDetail.tsx, Tasks.tsx, TemplateEditor.tsx, Templates.tsx, Users.tsx

## Odstránené súbory
- žiadne
