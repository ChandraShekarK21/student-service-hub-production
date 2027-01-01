const Order = require('../models/Order');
const Counter = require('../models/Counter');

/**
 * Generates an atomic, yearly order number such as ORD2026001.
 */
const generateOrderNumber = async () => {
  const year = new Date().getFullYear();
  const prefix = `ORD${year}`;
  const counterId = `orderNumber:${year}`;

  const orderNumbers = await Order.find({
    orderNumber: { $regex: new RegExp(`^${prefix}(?!${year})\\d{3,}$`) }
  }).select('orderNumber').lean();

  const highestExistingSequence = orderNumbers.reduce((highest, order) => {
    const sequence = Number(order.orderNumber.slice(prefix.length));
    return Number.isSafeInteger(sequence) ? Math.max(highest, sequence) : highest;
  }, 0);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const counter = await Counter.findOneAndUpdate(
      { _id: counterId },
      [
        {
          $set: {
            sequence: {
              $add: [
                {
                  $max: [
                    { $ifNull: ['$sequence', 0] },
                    highestExistingSequence
                  ]
                },
                1
              ]
            }
          }
        }
      ],
      { upsert: true, new: true, updatePipeline: true }
    );

    if (!counter) {
      throw new Error(`Unable to initialize or increment the order counter ${counterId}`);
    }

    const orderNumber = `${prefix}${String(counter.sequence).padStart(3, '0')}`;
    if (!await Order.exists({ orderNumber })) {
      return orderNumber;
    }
  }

  throw new Error(`Unable to generate a unique order number for ${year}`);
};

module.exports = generateOrderNumber;
