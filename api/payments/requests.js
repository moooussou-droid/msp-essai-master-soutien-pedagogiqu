import { handlePaymentRequests } from '../../server/paymentRequests.js';

export default async function handler(req, res) {
  return handlePaymentRequests(req, res);
}
