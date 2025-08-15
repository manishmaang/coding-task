import express from 'express'
const app = express();
import { queryWithPool, pool } from './config/database.js';
import jwt from 'jsonwebtoken'

await queryWithPool();

app.use(express.json({ extended: false }));

const server_error_response = (res, err) => {
    res.status(500).json({
        success: false,
        message: "INTERNAL SERVER ERROR",
        error: err.message || err
    })
}

app.post(`/register-user`, async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "BAD REQUEST"
            });
        }

        const existing_user = await pool.query('select * from users where email = $1', [email]);
        if (existing_user.rowCount > 0) {
            return res.status(400).json({
                success: false,
                message: "User already exists",
            })
        }

        const new_user = await pool.query('insert into users (email, password_hash) values ($1, $2) returning id, email', [email, password]);
        const token = jwt.sign({ email }, "codes_for_tommorow", { expiresIn: '5h' });

        return res.status(201).json({
            success: true,
            user: new_user.rows,
            token
        });
    } catch (err) {
        server_error_response(res, err);
    }

});

app.post(`/login`, async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "BAD REQUEST"
            });
        }

        const user_row = await pool.query('select * from users where email = $1', [email]);

        if (user_row.rowCount == 0) {
            return res.status(404).json({
                success: false,
                message: "RESOURCES NOT FOUND",
            });
        }
        const user = user_row.rows[0];

        if (password != user.password_hash) {
            return res.status(400).json({
                success: false,
                message: "INVALID CREDENTIALS"
            })
        }

        const token = jwt.sign({ email }, "codes_for_tommorow", { expiresIn: '5h' });

        return res.status(201).json({
            success: true,
            token
        });
    } catch (err) {
        server_error_response(res, err);
    }

});

app.use(async (req, res, next) => {
    try {
        const token = req.header('Authorization');
        if (!token) {
            return res.status(401).json({
                success: false,
                messge: "UNAUTHORIZED"
            });
        }

        try {
            jwt.verify(token, "codes_for_tommorow");
        } catch (verification_err) {
            return res.status(401).json({
                success: false,
                message: "TOKEN IS INVALID"
            });

        }
        next()
    } catch (err) {
        server_error_response(res, err);
    }
});

// Create an API to perform Create/Read/Update/Delete on category.
app.get('/all/categories', async (req, res) => {
    try {
        const category_rows = await pool.query('select * from category');
        return res.status(200).json({
            success: true,
            categories: category_rows.rows
        });

    } catch (err) {
        server_error_response(res, err);
    }
});

app.post('/category', async (req, res) => {
    try {
        const { name } = req.body;
        if (!name) {
            return res.status(400).json({
                success: false,
                message: "BAD REQUEST",
            })
        }
        const result = await pool.query('insert into category (name) values ($1) returning *', [name]);
        return res.status(201).json({
            success: true,
            categories: result.rows
        })

    } catch (err) {
       server_error_response(res, err);
    }
});

app.put('/category/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { name } = req.body;

        const result = await pool.query('update category set name = $1 where id = $2 returning *', [name, id]);
        if (result.rowCount == 0) {
            return res.status(404).json({
                success: false,
                message: "RESOURCE NOT FOUND",
            });
        }

        return res.status(200).json({
            success: true,
            categories: result.rows[0]
        })
    } catch (err) {
       server_error_response(res, err);
    }
});

app.delete('/category/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const result = await pool.query('select count(*) from services where category_id = $1', [id]);
        // console.log(result);
        if (result.rows[0].count > 0) {
            return res.status(400).json({
                success: false,
                message: "BAD REQUEST, CAN'T DELETE CATEGORY WITH SERVICE"
            });
        }

        const delete_result = await pool.query('delete from category where id = $1', [id]);
        if (delete_result.rowCount == 0) {
            return res.status(404).json({
                success: false,
                message: "RESOURCE NOT FOUND",
            });
        }

        return res.status(204).end();
    } catch (err) {
        server_error_response(res, err)
    }
});

app.post('/category/:id/service', async (req, res) => {
    const client = await pool.connect();
    await client.query('BEGIN');
    try {
        const { id } = req.params;

        if(!req?.body){
            return res.status(400).json({
                success: false,
                message: "BAD RESQUEST"
            })
        }

        const { name = null, type = null, service_prices = null } = req?.body;
        if (!name || !type || !service_prices || !Array.isArray(service_prices)) {
            return res.status(400).json({
                success: false,
                message: "BAD REQUEST",
            });
        }

        const category_result = await client.query('select id from category where id = $1', [id]);
        if (category_result.rowCount == 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({
                success: false,
                message: "RESOURCE NOT FOUND"
            });
        }

        const serice_result = await client.query('insert into services (category_id, name, type) values ($1, $2, $3) returning id', [id, name, type]);

        const service_id = serice_result.rows[0].id;

        const service_price_query = service_prices.map(option => client.query('insert into service_price_option (service_id, duration, price, type) values ($1, $2, $3, $4)', [service_id, option.duration, option.price, option.type]));

        await Promise.all(service_price_query);

        await client.query('COMMIT');

        res.status(200).json({
            success: true,
            service_id,
            name,
            type,
            service_prices
        });
    } catch (err) {
        await client.query('ROLLBACK');
        server_error_response(res, err);
    } finally {
        client.release();
    }
});

app.get('/category/:id/services', async (req, res) => {
    try {
        const { id } = req.params;
        const service_result = await pool.query('select * from services where category_id = $1', [id]);
        const services = service_result.rows;

        if (!services.length) {
            return res.status(200).json({
                success: true,
                services: []
            })
        }

        const service_ids = services.map((service) => service.id);

        const price_option_results = await pool.query('select * from service_price_option where service_id = any($1::int[])', [service_ids]);

        const service_prices = price_option_results.rows;
        const service_with_prices = services.map(service => {
            service.price_options = service_prices.filter(p => p.service_id == service.id);
            return service;
        });

        return res.status(200).json({
            success: true,
            services: service_with_prices
        })
    } catch (err) {
        server_error_response(res, err);
    }
});

app.put('category/:id/service/:serviceId', async (req, res) => {
    const client = await pool.connect();
    await client.query('BEGIN')
    try {
        const { id, serviceId } = req.params;
        const { name, type, price_options, price_query } = req.body;

        const service_update = await client.query('update services set name = coalesce($1,name), type = coalesce($2,type) where id = $3 and category_id = $4 returning *', [name, type, serviceId, id]);

        if (service_update.rowCount == 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({
                success: false,
                message: "RESOURCE NOT FOUND",
            })
        }

        if (price_query == 'delete') {
            await client.query('delete from service_price_option where service_id = $1', [serviceId]);
        }

        if (!price_options.length) {
            let price_queries = null;
            if (price_query == 'add') {
                price_queries = price_options.map((p) = client.query('insert into service_price_option(service_id, duration, price, type) values ($1, $2, $3 , $4)', [serviceId, p.duration, p.price, p.type]));
            }
            if (price_queries?.length) await Promise.all(price_queries)
        }

        await client.query('COMMIT');
        res.status(200).json({
            services: service_update.rows[0]
        })
    } catch (err) {
        await client.query('ROLLBACK');
        server_error_response(res, err);
    } finally {
        client.release()
    }
});

app.delete('/:id/service/:serviceId', async (req, res) => {
    try {
        const result = await pool.query('delete from services where id = $1 and category_id = $2 returning *', [req.params.serviceId, req.params.id]);
        // console.log(`logging the result : `, result);
        if (result.rowCount == 0) {
            return res.status(404).json({
                success: false,
                message: "RESOURCE NOT FOUND"
            });
        }
        return res.status(204).end()
    } catch (err) {
        server_error_response(res, err);
    }
});

app.listen('3000', () => {
    console.log(`Server is listening on port 3000`);
})


