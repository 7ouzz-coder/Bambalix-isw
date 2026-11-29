# Bambalix

Aplicación web para apoyar la atención y coordinación de eventos de NES Eventos. La página pública permite consultar la agenda y enviar una solicitud; el personal autorizado puede trabajar con eventos, clientes, cotizaciones, pagos y recursos.

## Estructura

- `backend/`: API con Node.js, Express, Prisma y PostgreSQL.
- `frontend/`: aplicación web con Next.js y React.

## Requisitos

- Node.js 22.12 o superior y npm.
- PostgreSQL y una base de datos creada para el proyecto.

## Puesta en marcha

Configura los archivos de entorno a partir de los ejemplos. Usa tus propios datos de conexión y no compartas contraseñas ni archivos `.env`.

### Backend

```bash
cd backend
cp .env.example .env
```

Edita `DATABASE_URL` y, si corresponde, `WEB_ORIGIN`, `HOST` y `PORT` en `.env`. Después instala las dependencias, genera el cliente de Prisma y aplica las migraciones a la base configurada:

```bash
npm ci
npm run db:generate
npm run db:deploy
npm run dev
```

Por defecto, la API usa `http://localhost:3001/api/v1`. Puedes comprobar su conexión con la base de datos en `http://localhost:3001/api/v1/health`.

### Frontend

En otra terminal:

```bash
cd frontend
cp .env.example .env
npm ci
npm run dev
```

El ejemplo usa `http://localhost:3000` para la web y `http://localhost:3001` como dirección de la API. Si cambias los puertos, actualiza `WEB_ORIGIN` en el backend y `NEXT_PUBLIC_API_URL` en el frontend.

## Pruebas

Ejecuta las pruebas de cada parte desde su carpeta:

```bash
# Backend
npm test

# Frontend
npm run test:run
```

Algunas pruebas de integración necesitan una base PostgreSQL de pruebas configurada por separado. Consulta las suites correspondientes antes de ejecutarlas.

## Consideraciones

Los clientes pueden enviar una solicitud sin iniciar sesión; esto no reserva la fecha automáticamente. Las acciones internas requieren una sesión y los permisos correspondientes. La agenda pública determina los días ocupados según las cotizaciones aprobadas y los abonos verificados.
