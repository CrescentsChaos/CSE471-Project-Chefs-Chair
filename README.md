# Chef's Chair

**1. API**
```bash
cd server
cp .env.example .env   
npm install
npm run dev              # http://localhost:1530
```

**2. Web app** 
```bash
cd client
npm install
npm run dev              # http://localhost:5173
```

The Vite dev server proxies `/api` to the API, so no extra config is needed.

## API

| Method | Route                   | Action            |
|--------|-------------------------|-------------------|
| GET    | /api/restaurants        | List restaurants  |
| POST   | /api/restaurants        | Add a restaurant  |
| PUT    | /api/restaurants/:id    | Edit a restaurant |
| DELETE | /api/restaurants/:id    | Delete one        |

Fields: `name`, `location` , `logo` , `description`, `cuisineType`, `phone`, `email`, `website`.
