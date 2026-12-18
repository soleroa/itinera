# CLAUDE.md

## CI

`.github/workflows/ci.yml` corre en cada push a `main` y en cada PR, con Node fijado en `.nvmrc`
y npm 10.9.8. Los mismos pasos en local, desde la raíz:

```bash
(cd backend  && npm ci && npm audit --audit-level=high && npm run lint && npm run typecheck && npm test && npm run build)
(cd frontend && npm ci && npm audit --audit-level=high && npm run lint && npm run typecheck && npm test && npm run build)
(cd frontend && npx playwright install chromium && npm run test:e2e)
```

Las actions van fijadas por hash de commit y el workflow tiene permisos de solo lectura.
Todavía no hay despliegue (CD) configurado.

## Flujo de trabajo

Hay autorización para commitear, mergear a `main` y hacer push sin pedir confirmación:

1. Crear una rama desde `main` actualizado.
2. Hacer los cambios y probarlos funcionando.
3. Correr en local los mismos pasos que el CI.
4. Si todo pasa: commitear, mergear a `main`, hacer push y borrar la rama.
5. Revisar que el CI (y el despliegue) terminen bien. Si algo falla, avisar.

Frenar y preguntar antes si:

- algún paso falla, aunque parezca que no es por el cambio;
- hay que hacer `push --force`, reescribir historia o borrar algo sin mergear;
- habría que desactivar o relajar un test, un control de seguridad o el CI;
- hay conflictos con `main`;
- el cambio toca datos de producción, migraciones, secretos o la configuración de despliegue.

Al terminar, contar qué se subió, qué se verificó y qué no.
