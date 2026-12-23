require('dotenv').config();
const pool = require('../database');

async function addDiscountPercentColumn() {
  const client = await pool.connect();

  try {
    console.log('Starting migration: Adding discount_percent column to orders table...');

    await client.query(`
      ALTER TABLE orders
      ADD COLUMN IF NOT EXISTS discount_percent DECIMAL(7, 2) DEFAULT 0;
    `);

    console.log('✓ Successfully added discount_percent column to orders table');

    try {
      await client.query(`
        COMMENT ON COLUMN orders.discount_percent IS 'Discount percentage applied to order items subtotal; orders.discount stores the calculated rupee discount';
      `);
      console.log('✓ Successfully added column comment');
    } catch (commentErr) {
      console.log('Note: Column comment not added (this is optional)');
    }

    console.log('\nMigration completed successfully!');
  } catch (error) {
    console.error('Error running migration:', error);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

addDiscountPercentColumn()
  .then(() => {
    console.log('Done!');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
