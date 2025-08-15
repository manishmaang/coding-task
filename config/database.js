import 'dotenv/config'
import { Pool } from 'pg';

const pool = new Pool({connectionString: process.env.DB_URI});

async function queryWithPool() {
    try {
        const res = await pool.query('SELECT NOW()');
        console.log(`Connected to the db`);
    } catch (err) {
        console.error('Error querying with pool:', err);
    } 
}

export { queryWithPool, pool };