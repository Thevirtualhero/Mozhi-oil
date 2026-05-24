require('dotenv').config();
const express  = require('express');
const mongoose = require('mongoose');
const cors     = require('cors');
const bcrypt   = require('bcryptjs');
const jwt      = require('jsonwebtoken');
const path     = require('path');
const crypto   = require('crypto');

const app = express();
app.use(express.json());
app.use(cors({ origin: '*' }));
app.use(express.static(path.join(__dirname, 'public')));

const PORT       = process.env.PORT       || 5000;
const MONGO_URI  = process.env.MONGO_URI  || 'mongodb://localhost:27017/mozhi_oil';
const JWT_SECRET = process.env.JWT_SECRET || 'mozhi_secret_2025';
const ADMIN_EMAIL    = process.env.ADMIN_EMAIL    || 'admin@mozhioil.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'ChangeThisStrongPassword!';
const ADMIN_NAME     = process.env.ADMIN_NAME     || 'MOZHI Admin';
const RAZORPAY_KEY_ID     = process.env.RAZORPAY_KEY_ID     || '';
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || '';

// ─── DB CONNECTION ──────────────────────────────────────────────────────────
mongoose.connect(MONGO_URI)
  .then(async () => {
    console.log('✅ MongoDB connected');
    await bootstrapAdmin();
  })
  .catch(err => console.error('❌ MongoDB error:', err.message));

// ─── SCHEMAS ────────────────────────────────────────────────────────────────
const UserSchema = new mongoose.Schema({
  name:     { type: String, required: true },
  phone:    { type: String, required: true, unique: true },
  email:    { type: String, required: true, unique: true },
  address:  { type: String },
  password: { type: String, required: true },
  code:     { type: String, default: 'MOZIL10' },
  role:     { type: String, default: 'customer' },
  wishlist: [{ type: String }],
  firstOrderUsed: { type: Boolean, default: false },
  createdAt:{ type: Date, default: Date.now }
});

const OrderSchema = new mongoose.Schema({
  orderId:     { type: String, required: true, unique: true },
  customer:    { type: String, required: true },
  phone:       { type: String, required: true },
  email:       { type: String, default: '' },
  address:     { type: String, required: true },
  pincode:     { type: String, default: '' },
  items:       [{ name: String, size: String, qty: Number, price: Number }],
  total:       { type: Number, required: true },
  delivery:    { type: Number, default: 0 },
  discountApplied: { type: Boolean, default: false },
  discountAmount:  { type: Number, default: 0 },
  status:      { type: String, default: 'Processing',
                 enum: ['Processing','Dispatched','Out for Delivery','Delivered','Cancelled'] },
  type:        { type: String, default: 'COD' },
  whatsappSent:{ type: Boolean, default: false },
  createdAt:   { type: Date, default: Date.now }
});

const ReviewSchema = new mongoose.Schema({
  userId:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name:     { type: String, required: true },
  product:  { type: String, required: true },
  stars:    { type: Number, required: true, min: 1, max: 5 },
  text:     { type: String, required: true, minlength: 10 },
  createdAt:{ type: Date, default: Date.now }
});
ReviewSchema.index({ userId: 1, product: 1 }, { unique: true });

const VisitorSchema = new mongoose.Schema({
  page:     String,
  action:   String,
  device:   String,
  os:       String,
  browser:  String,
  ua:       String,
  ip:       String,
  user:     String,
  createdAt:{ type: Date, default: Date.now }
});

const ChatMessageSchema = new mongoose.Schema({
  role:      { type: String, enum: ['user','assistant'], required: true },
  content:   { type: String, required: true },
  createdAt: { type: Date, default: Date.now }
});

const ChatHistorySchema = new mongoose.Schema({
  userId:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  messages: [ChatMessageSchema],
  updatedAt:{ type: Date, default: Date.now }
});

const User        = mongoose.model('User',        UserSchema);
const Order       = mongoose.model('Order',       OrderSchema);
const Review      = mongoose.model('Review',      ReviewSchema);
const Visitor     = mongoose.model('Visitor',     VisitorSchema);
const ChatHistory = mongoose.model('ChatHistory', ChatHistorySchema);

// ─── BOOTSTRAP ADMIN ────────────────────────────────────────────────────────
async function bootstrapAdmin() {
  try {
    const existing = await User.findOne({ email: ADMIN_EMAIL });
    const hashed   = await bcrypt.hash(ADMIN_PASSWORD, 10);
    if (existing) {
      existing.password = hashed;
      existing.role     = 'admin';
      existing.name     = ADMIN_NAME;
      await existing.save();
    } else {
      await User.create({
        name: ADMIN_NAME, phone: '0000000000',
        email: ADMIN_EMAIL, password: hashed, role: 'admin'
      });
    }
    console.log(`✅ Admin ready: ${ADMIN_EMAIL}`);
  } catch(e) { console.error('Admin bootstrap error:', e.message); }
}

// ─── VALIDATION HELPERS ─────────────────────────────────────────────────────
function validPhone(p)   { return /^(\+?91)?[6-9]\d{9}$/.test(p.replace(/\s/g,'')); }
function validEmail(e)   { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }
function validPincode(p) { return /^\d{6}$/.test(p); }

// ─── MIDDLEWARE ──────────────────────────────────────────────────────────────
function dbReady(req, res, next) {
  // 1 = connected, 2 = connecting (allow both)
  if (mongoose.connection.readyState < 1)
    return res.status(503).json({ error: 'Database not connected. Please try again shortly.' });
  next();
}
function auth(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Login required' });
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'Session expired, please login again' }); }
}
function adminOnly(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
  next();
}

// ─── AUTH ────────────────────────────────────────────────────────────────────
app.post('/api/register', dbReady, async (req, res) => {
  try {
    const { name, phone, email, address, password } = req.body;
    if (!name || !phone || !email || !password)
      return res.status(400).json({ error: 'All fields required' });
    if (!validPhone(phone))  return res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number' });
    if (!validEmail(email))  return res.status(400).json({ error: 'Enter a valid email address' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
    if (await User.findOne({ $or: [{ phone }, { email }] }))
      return res.status(409).json({ error: 'Account already exists with this phone/email' });
    const hashed = await bcrypt.hash(password, 10);
    const user   = await User.create({ name, phone, email, address, password: hashed });
    const token  = jwt.sign({ id: user._id, role: user.role, name: user.name }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, user: { name: user.name, email: user.email, phone: user.phone, code: user.code, role: user.role } });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/login', dbReady, async (req, res) => {
  try {
    const { id, password } = req.body;
    if (!id || !password) return res.status(400).json({ error: 'Phone/email and password required' });
    const user = await User.findOne({ $or: [{ phone: id }, { email: id }] });
    if (!user || !await bcrypt.compare(password, user.password))
      return res.status(401).json({ error: 'Wrong phone/email or password' });
    const token = jwt.sign({ id: user._id, role: user.role, name: user.name }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, user: { name: user.name, email: user.email, phone: user.phone, code: user.code, role: user.role, wishlist: user.wishlist } });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ─── WISHLIST ────────────────────────────────────────────────────────────────
app.get('/api/wishlist', dbReady, auth, async (req, res) => {
  const user = await User.findById(req.user.id).select('wishlist');
  res.json({ wishlist: user?.wishlist || [] });
});
app.post('/api/wishlist/toggle', dbReady, auth, async (req, res) => {
  const { productKey } = req.body;
  const user = await User.findById(req.user.id);
  const idx  = user.wishlist.indexOf(productKey);
  if (idx > -1) user.wishlist.splice(idx, 1); else user.wishlist.push(productKey);
  await user.save();
  res.json({ wishlist: user.wishlist, added: idx === -1 });
});

// ─── ORDERS ──────────────────────────────────────────────────────────────────
app.post('/api/orders', dbReady, async (req, res) => {
  try {
    const { customer, phone, email, address, pincode, items, total, delivery, type, applyDiscount } = req.body;
    if (!customer || !phone || !address || !items?.length)
      return res.status(400).json({ error: 'Name, phone, address and items are required' });
    if (!validPhone(phone))    return res.status(400).json({ error: 'Invalid phone number' });
    if (pincode && !validPincode(pincode)) return res.status(400).json({ error: 'Invalid 6-digit pincode' });

    // Discount logic: 10% first order only, enforced in backend
    let finalTotal = total;
    let discountApplied = false;
    let discountAmount = 0;
    let userId = null;

    // Check auth token for discount eligibility
    const token = req.headers.authorization?.split(' ')[1];
    if (token && applyDiscount) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        userId = decoded.id;
        const user = await User.findById(userId);
        if (user && !user.firstOrderUsed) {
          // Apply 10% discount
          discountAmount = Math.round(total * 0.10);
          finalTotal = total - discountAmount;
          discountApplied = true;
        }
      } catch (e) { /* invalid token, no discount */ }
    }

    const orderId = 'MOZ' + Date.now().toString(36).toUpperCase();
    const order   = await Order.create({
      orderId, customer, phone, email, address, pincode, items,
      total: finalTotal, delivery, type,
      discountApplied, discountAmount
    });

    // Mark first order used if discount applied
    if (discountApplied && userId) {
      await User.findByIdAndUpdate(userId, { firstOrderUsed: true });
    }

    res.json({
      orderId: order.orderId, _id: order._id,
      discountApplied, discountAmount,
      finalTotal,
      message: discountApplied
        ? `Order placed! 10% first-order discount applied (₹${discountAmount} off)`
        : 'Order placed successfully!'
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ─── DISCOUNT ELIGIBILITY CHECK ─────────────────────────────────────────────
app.get('/api/discount/eligibility', dbReady, auth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('firstOrderUsed name');
    if (!user) return res.status(404).json({ error: 'User not found' });
    const eligible = !user.firstOrderUsed;
    res.json({
      eligible,
      percent: eligible ? 10 : 0,
      message: eligible
        ? '10% first-order discount available!'
        : 'First-order discount already used.'
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/orders/track', dbReady, async (req, res) => {
  const { q } = req.query;
  if (!q) return res.status(400).json({ error: 'Order ID or phone required' });
  const phone10 = q.replace(/\D/g,'').slice(-10);
  const order = await Order.findOne({
    $or: [{ orderId: q.trim().toUpperCase() }, { phone: { $regex: phone10 + '$' } }]
  });
  if (!order) return res.status(404).json({ error: 'Order not found. Check your Order ID or phone number.' });
  res.json(order);
});

app.get('/api/orders', dbReady, auth, adminOnly, async (req, res) => {
  const { search, status, limit = 200 } = req.query;
  let query = {};
  if (status && status !== 'all') query.status = status;
  if (search) {
    const s = search.trim();
    query.$or = [
      { orderId: { $regex: s, $options: 'i' } },
      { customer: { $regex: s, $options: 'i' } },
      { phone: { $regex: s.replace(/\D/g,'').slice(-10) } },
      { email: { $regex: s, $options: 'i' } }
    ];
  }
  const orders = await Order.find(query).sort({ createdAt: -1 }).limit(parseInt(limit));
  res.json(orders);
});

app.patch('/api/orders/:id/status', dbReady, auth, adminOnly, async (req, res) => {
  const { status } = req.body;
  const allowed = ['Processing','Dispatched','Out for Delivery','Delivered','Cancelled'];
  if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const order = await Order.findByIdAndUpdate(req.params.id, { status }, { new: true });
  if (!order) return res.status(404).json({ error: 'Order not found' });
  res.json(order);
});

// ─── REVIEWS ─────────────────────────────────────────────────────────────────
app.get('/api/reviews', dbReady, async (req, res) => {
  const filter = req.query.product ? { product: req.query.product } : {};
  const reviews = await Review.find(filter).sort({ createdAt: -1 }).limit(100);
  res.json(reviews);
});

app.post('/api/reviews', dbReady, auth, async (req, res) => {
  try {
    const { product, stars, text } = req.body;
    if (!product || !stars || !text) return res.status(400).json({ error: 'All fields required' });
    if (text.length < 10) return res.status(400).json({ error: 'Review too short (min 10 chars)' });
    const user   = await User.findById(req.user.id);
    const review = await Review.create({ userId: req.user.id, name: user.name, product, stars, text });
    res.json(review);
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'You already reviewed this product' });
    res.status(500).json({ error: err.message });
  }
});

// ─── ADMIN ───────────────────────────────────────────────────────────────────
app.get('/api/admin/stats', dbReady, auth, adminOnly, async (req, res) => {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [users, orders, reviews, visitors, revAgg, rev30Agg, statusAgg] = await Promise.all([
    User.countDocuments({ role: { $ne: 'admin' } }),
    Order.countDocuments(),
    Review.countDocuments(),
    Visitor.countDocuments(),
    Order.aggregate([{ $match:{ status:{$ne:'Cancelled'} } },{ $group:{ _id:null, total:{ $sum:'$total' } } }]),
    Order.aggregate([{ $match:{ status:{$ne:'Cancelled'}, createdAt:{ $gte: thirtyDaysAgo } } },{ $group:{ _id:null, total:{ $sum:'$total' }, count:{ $sum:1 } } }]),
    Order.aggregate([{ $group:{ _id:'$status', count:{ $sum:1 } } }])
  ]);
  const revenue     = revAgg[0]?.total || 0;
  const rev30       = rev30Agg[0]?.total || 0;
  const orders30    = rev30Agg[0]?.count || 0;
  const aov         = orders > 0 ? Math.round(revenue / orders) : 0;
  const statusBreakdown = {};
  statusAgg.forEach(s => { statusBreakdown[s._id] = s.count; });
  res.json({ users, orders, reviews, visitors, revenue, rev30, orders30, aov, statusBreakdown });
});

app.get('/api/admin/analytics', dbReady, auth, adminOnly, async (req, res) => {
  try {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const endOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [
      todayOrders, monthOrders, lastMonthOrders,
      monthNewUsers, lastMonthNewUsers,
      todayVisitors, monthVisitors,
      monthlyRevAgg, dailyRevAgg, monthlyOrdersAgg,
      topProductsAgg, statusAgg, paymentAgg
    ] = await Promise.all([
      // Today orders
      Order.aggregate([
        { $match: { status: { $ne: 'Cancelled' }, createdAt: { $gte: startOfToday } } },
        { $group: { _id: null, total: { $sum: '$total' }, count: { $sum: 1 } } }
      ]),
      // This month orders
      Order.aggregate([
        { $match: { status: { $ne: 'Cancelled' }, createdAt: { $gte: startOfMonth } } },
        { $group: { _id: null, total: { $sum: '$total' }, count: { $sum: 1 } } }
      ]),
      // Last month orders
      Order.aggregate([
        { $match: { status: { $ne: 'Cancelled' }, createdAt: { $gte: startOfLastMonth, $lte: endOfLastMonth } } },
        { $group: { _id: null, total: { $sum: '$total' }, count: { $sum: 1 } } }
      ]),
      // New users this month
      User.countDocuments({ role: { $ne: 'admin' }, createdAt: { $gte: startOfMonth } }),
      // New users last month
      User.countDocuments({ role: { $ne: 'admin' }, createdAt: { $gte: startOfLastMonth, $lte: endOfLastMonth } }),
      // Today visitors
      Visitor.countDocuments({ createdAt: { $gte: startOfToday } }),
      // This month visitors
      Visitor.countDocuments({ createdAt: { $gte: startOfMonth } }),
      // Monthly revenue - last 12 months
      Order.aggregate([
        { $match: { status: { $ne: 'Cancelled' }, createdAt: { $gte: new Date(now.getFullYear(), now.getMonth() - 11, 1) } } },
        { $group: { _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } }, revenue: { $sum: '$total' }, orders: { $sum: 1 }, aov: { $avg: '$total' } } },
        { $sort: { '_id.year': 1, '_id.month': 1 } }
      ]),
      // Daily revenue - last 30 days
      Order.aggregate([
        { $match: { status: { $ne: 'Cancelled' }, createdAt: { $gte: thirtyDaysAgo } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, revenue: { $sum: '$total' }, orders: { $sum: 1 } } },
        { $sort: { _id: 1 } }
      ]),
      // Monthly orders count - last 12 months
      Order.aggregate([
        { $match: { createdAt: { $gte: new Date(now.getFullYear(), now.getMonth() - 11, 1) } } },
        { $group: { _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' }, status: '$status' }, count: { $sum: 1 } } },
        { $sort: { '_id.year': 1, '_id.month': 1 } }
      ]),
      // Top products by revenue
      Order.aggregate([
        { $match: { status: { $ne: 'Cancelled' } } },
        { $unwind: '$items' },
        { $group: { _id: '$items.name', revenue: { $sum: { $multiply: ['$items.price', '$items.qty'] } }, qty: { $sum: '$items.qty' }, orders: { $sum: 1 } } },
        { $sort: { revenue: -1 } },
        { $limit: 6 }
      ]),
      // Status breakdown
      Order.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      // Payment type breakdown
      Order.aggregate([{ $group: { _id: '$type', count: { $sum: 1 }, revenue: { $sum: '$total' } } }])
    ]);

    // Monthly user acquisition - last 12 months
    const userAcqAgg = await User.aggregate([
      { $match: { role: { $ne: 'admin' }, createdAt: { $gte: new Date(now.getFullYear(), now.getMonth() - 11, 1) } } },
      { $group: { _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } }, newUsers: { $sum: 1 } } },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    // Monthly visitor stats - last 12 months
    const visitorAcqAgg = await Visitor.aggregate([
      { $match: { createdAt: { $gte: new Date(now.getFullYear(), now.getMonth() - 11, 1) } } },
      { $group: { _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } }, visits: { $sum: 1 } } },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    const todayRev = todayOrders[0]?.total || 0;
    const todayOrderCount = todayOrders[0]?.count || 0;
    const monthRev = monthOrders[0]?.total || 0;
    const monthOrderCount = monthOrders[0]?.count || 0;
    const lastMonthRev = lastMonthOrders[0]?.total || 0;
    const lastMonthOrderCount = lastMonthOrders[0]?.count || 0;
    const revChange = lastMonthRev > 0 ? Math.round(((monthRev - lastMonthRev) / lastMonthRev) * 100) : null;
    const orderChange = lastMonthOrderCount > 0 ? Math.round(((monthOrderCount - lastMonthOrderCount) / lastMonthOrderCount) * 100) : null;
    const userChange = lastMonthNewUsers > 0 ? Math.round(((monthNewUsers - lastMonthNewUsers) / lastMonthNewUsers) * 100) : null;

    const statusBreakdown = {};
    statusAgg.forEach(s => { statusBreakdown[s._id] = s.count; });

    const paymentBreakdown = {};
    paymentAgg.forEach(p => { paymentBreakdown[p._id] = { count: p.count, revenue: p.revenue }; });

    // Build month labels for last 12 months
    const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const months12 = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months12.push({ year: d.getFullYear(), month: d.getMonth() + 1, label: monthNames[d.getMonth()] + ' ' + String(d.getFullYear()).slice(2) });
    }

    const monthlyRevMap = {};
    monthlyRevAgg.forEach(m => { monthlyRevMap[`${m._id.year}-${m._id.month}`] = m; });
    const userAcqMap = {};
    userAcqAgg.forEach(m => { userAcqMap[`${m._id.year}-${m._id.month}`] = m.newUsers; });
    const visitorMap = {};
    visitorAcqAgg.forEach(m => { visitorMap[`${m._id.year}-${m._id.month}`] = m.visits; });

    const monthlySummary = months12.map(m => {
      const key = `${m.year}-${m.month}`;
      const rev = monthlyRevMap[key];
      return {
        label: m.label,
        revenue: rev?.revenue || 0,
        orders: rev?.orders || 0,
        aov: rev?.aov ? Math.round(rev.aov) : 0,
        newUsers: userAcqMap[key] || 0,
        visitors: visitorMap[key] || 0
      };
    });

    res.json({
      kpi: {
        todayRev, todayOrderCount,
        monthRev, monthOrderCount,
        lastMonthRev, lastMonthOrderCount,
        revChange, orderChange,
        monthNewUsers, lastMonthNewUsers, userChange,
        todayVisitors, monthVisitors
      },
      monthlySummary,
      dailyRevAgg,
      topProducts: topProductsAgg,
      statusBreakdown,
      paymentBreakdown
    });
  } catch (err) {
    console.error('Analytics error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/users', dbReady, auth, adminOnly, async (req, res) => {
  res.json(await User.find({ role: { $ne: 'admin' } }).select('-password').sort({ createdAt: -1 }));
});

app.get('/api/admin/visitors', dbReady, auth, adminOnly, async (req, res) => {
  res.json(await Visitor.find().sort({ createdAt: -1 }).limit(200));
});

// ─── CSV EXPORTS ─────────────────────────────────────────────────────────────
function toCSV(rows, cols) {
  const hdr  = cols.map(c => c.label).join(',');
  const body = rows.map(r => cols.map(c => {
    const v = String(r[c.key] ?? '').replace(/"/g,'""');
    return `"${v}"`;
  }).join(',')).join('\n');
  return hdr + '\n' + body;
}

app.get('/api/admin/export/orders', dbReady, auth, adminOnly, async (req, res) => {
  const orders = await Order.find().sort({ createdAt: -1 });
  const csv = toCSV(orders.map(o => ({
    orderId: o.orderId, customer: o.customer, phone: o.phone,
    email: o.email || '', address: o.address, pincode: o.pincode || '',
    total: o.total, delivery: o.delivery, status: o.status, type: o.type,
    items: o.items.map(i => `${i.name}(${i.size}×${i.qty})`).join('; '),
    date: new Date(o.createdAt).toLocaleString('en-IN')
  })), [
    {key:'orderId',label:'Order ID'},{key:'customer',label:'Customer'},
    {key:'phone',label:'Phone'},{key:'email',label:'Email'},
    {key:'address',label:'Address'},{key:'pincode',label:'Pincode'},
    {key:'items',label:'Items'},{key:'total',label:'Total'},
    {key:'delivery',label:'Delivery'},{key:'status',label:'Status'},
    {key:'type',label:'Type'},{key:'date',label:'Date'}
  ]);
  res.setHeader('Content-Type','text/csv');
  res.setHeader('Content-Disposition','attachment; filename="orders.csv"');
  res.send(csv);
});

app.get('/api/admin/export/users', dbReady, auth, adminOnly, async (req, res) => {
  const users = await User.find({ role:{ $ne:'admin' } }).select('-password');
  const csv = toCSV(users.map(u => ({
    name: u.name, phone: u.phone, email: u.email,
    address: u.address || '', code: u.code,
    date: new Date(u.createdAt).toLocaleString('en-IN')
  })), [
    {key:'name',label:'Name'},{key:'phone',label:'Phone'},
    {key:'email',label:'Email'},{key:'address',label:'Address'},
    {key:'code',label:'Code'},{key:'date',label:'Joined'}
  ]);
  res.setHeader('Content-Type','text/csv');
  res.setHeader('Content-Disposition','attachment; filename="users.csv"');
  res.send(csv);
});

app.get('/api/admin/export/reviews', dbReady, auth, adminOnly, async (req, res) => {
  const reviews = await Review.find().sort({ createdAt: -1 });
  const csv = toCSV(reviews.map(r => ({
    name: r.name, product: r.product, stars: r.stars, text: r.text,
    date: new Date(r.createdAt).toLocaleString('en-IN')
  })), [
    {key:'name',label:'Reviewer'},{key:'product',label:'Product'},
    {key:'stars',label:'Stars'},{key:'text',label:'Review'},{key:'date',label:'Date'}
  ]);
  res.setHeader('Content-Type','text/csv');
  res.setHeader('Content-Disposition','attachment; filename="reviews.csv"');
  res.send(csv);
});

// ─── VISITOR TRACKING ────────────────────────────────────────────────────────
app.post('/api/track', dbReady, async (req, res) => {
  const { page, action, device, os, browser, ua, user } = req.body;
  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || '';
  await Visitor.create({ page, action, device, os, browser, ua, ip, user });
  res.json({ ok: true });
});

// ─── RAZORPAY PAYMENT ────────────────────────────────────────────────────────
app.get('/api/payment/config', (req, res) => {
  res.json({ key: RAZORPAY_KEY_ID || '' });
});

app.post('/api/payment/create-order', dbReady, async (req, res) => {
  if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
    return res.status(503).json({ error: 'Razorpay not configured. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to .env' });
  }
  try {
    const { amount, currency = 'INR' } = req.body;
    if (!amount || amount < 100) return res.status(400).json({ error: 'Invalid amount' });
    const orderData = {
      amount: Math.round(amount),
      currency,
      receipt: 'MOZ' + Date.now().toString(36).toUpperCase(),
      payment_capture: 1
    };
    const auth = Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString('base64');
    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: { 'Authorization': `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(orderData)
    });
    if (!response.ok) {
      const err = await response.json();
      return res.status(400).json({ error: err.error?.description || 'Razorpay order creation failed' });
    }
    const rzpOrder = await response.json();
    res.json(rzpOrder);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/payment/verify', dbReady, async (req, res) => {
  try {
    const {
      razorpay_order_id, razorpay_payment_id, razorpay_signature,
      customer, phone, email, address, pincode, items, total, delivery, applyDiscount
    } = req.body;

    // Verify Razorpay signature
    if (RAZORPAY_KEY_SECRET && razorpay_order_id && razorpay_payment_id && razorpay_signature) {
      const body = razorpay_order_id + '|' + razorpay_payment_id;
      const expectedSig = crypto.createHmac('sha256', RAZORPAY_KEY_SECRET).update(body).digest('hex');
      if (expectedSig !== razorpay_signature) {
        return res.status(400).json({ error: 'Payment signature verification failed' });
      }
    }

    // Discount logic for Razorpay
    let finalTotal = total || 0;
    let discountApplied = false;
    let discountAmount = 0;
    let userId = null;
    const token = req.headers.authorization?.split(' ')[1];
    if (token && applyDiscount) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        userId = decoded.id;
        const user = await User.findById(userId);
        if (user && !user.firstOrderUsed) {
          discountAmount = Math.round((total || 0) * 0.10);
          finalTotal = (total || 0) - discountAmount;
          discountApplied = true;
        }
      } catch (e) { /* no discount */ }
    }

    // Save order to MongoDB
    const orderId = 'MOZ' + Date.now().toString(36).toUpperCase();
    const order = await Order.create({
      orderId, customer, phone: phone || '0000000000',
      email: email || '', address: address || '',
      pincode: pincode || '', items: items || [],
      total: finalTotal, delivery: delivery || 0,
      discountApplied, discountAmount,
      type: 'Razorpay', status: 'Processing',
      whatsappSent: false
    });

    if (discountApplied && userId) {
      await User.findByIdAndUpdate(userId, { firstOrderUsed: true });
    }

    res.json({
      orderId: order.orderId, _id: order._id,
      paymentId: razorpay_payment_id,
      discountApplied, discountAmount, finalTotal
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── MOZHI SUPPORT CHAT ─────────────────────────────────────────────────────
app.get('/api/chat/history', dbReady, auth, async (req, res) => {
  try {
    const chat = await ChatHistory.findOne({ userId: req.user.id });
    res.json({ messages: chat?.messages || [] });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/chat/message', dbReady, auth, async (req, res) => {
  try {
    const { message } = req.body;
    if (!message?.trim()) return res.status(400).json({ error: 'Message required' });

    const user = await User.findById(req.user.id).select('name email phone');
    const orders = await Order.find({ $or: [{ email: user.email }, { phone: user.phone }] })
      .sort({ createdAt: -1 }).limit(5);

    // Build contextual reply
    const userMsg = { role: 'user', content: message.trim(), createdAt: new Date() };
    const reply = buildSupportReply(message.trim(), user, orders);
    const assistantMsg = { role: 'assistant', content: reply, createdAt: new Date() };

    await ChatHistory.findOneAndUpdate(
      { userId: req.user.id },
      { $push: { messages: { $each: [userMsg, assistantMsg] } }, updatedAt: new Date() },
      { upsert: true, new: true }
    );

    res.json({ reply, ordersContext: orders.length });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/chat/history', dbReady, auth, async (req, res) => {
  try {
    await ChatHistory.findOneAndUpdate(
      { userId: req.user.id },
      { messages: [], updatedAt: new Date() },
      { upsert: true }
    );
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ─── KNOWLEDGE BASE ─────────────────────────────────────────────────────────
const KB = {
  products: {
    coc: { name: 'Coconut Oil', price: '₹220 (500ml) / ₹420 (1L)', use: 'cooking, hair, skin', benefit: 'Rich in lauric acid — boosts immunity, supports heart health, excellent for hair growth and skin nourishment.', tip: 'Best for South Indian cooking, tempering, and daily hair oiling. Solidifies below 24°C — perfectly normal, just warm gently to liquefy.' },
    ses: { name: 'Sesame Oil', price: '₹180 (500ml) / ₹340 (1L)', use: 'cooking, pickling, massage, Ayurveda', benefit: 'High in antioxidants and Vitamin E, anti-inflammatory. Ayurvedic gold standard. Authentic flavour in Tamil cooking.', tip: 'Perfect for tadka, rice dishes, and traditional recipes. Used in oil pulling and Ayurvedic massage (abhyanga). Medium heat cooking.' },
    gn:  { name: 'Groundnut Oil', price: '₹130 (500ml) / ₹250 (1L)', use: 'deep frying, stir-frying, everyday cooking', benefit: 'High smoke point, rich in Vitamin E and monounsaturated fats. Heart-healthy, ideal for high-heat cooking.', tip: 'Best for deep frying, biryanis, and stir-fries. Neutral flavour enhances your food, not overpowers it.' },
    cas: { name: 'Castor Oil', price: 'Contact for pricing', use: 'hair growth, eyelashes, skin care', benefit: 'Stimulates hair follicles, deeply conditions scalp, promotes thick lashes and brows. Rich in ricinoleic acid.', tip: 'Apply to scalp 30 mins before hair wash. Mix with coconut oil for easier application. Hair/skin use only — not for cooking.' },
  },
  cooking: {
    'deep fry': 'Groundnut Oil — highest smoke point, neutral flavour, handles high heat perfectly.',
    'fry': 'Groundnut Oil — highest smoke point, handles high heat perfectly.',
    'biryani': 'Groundnut Oil — neutral taste lets the spices shine.',
    'stir fry': 'Groundnut Oil — high smoke point, light texture.',
    'south indian': 'Sesame Oil for tempering, Coconut Oil for curries and chutneys.',
    'traditional': 'Sesame Oil — the authentic Tamil kitchen essential.',
    'hair': 'Coconut Oil for daily nourishment, Castor Oil for growth and thickness.',
    'skin': 'Coconut Oil for moisturising, Sesame Oil for Ayurvedic massage.',
    'ayurveda': 'Sesame Oil — the Ayurvedic gold standard for abhyanga and oil pulling.',
    'massage': 'Sesame Oil — deeply nourishing, used in traditional Ayurvedic practices.',
  }
};

// ─── INTENT DETECTION ────────────────────────────────────────────────────────
function detectIntent(m) {
  const checks = [
    // Specific products first (before generic health/recommend)
    { intent: 'coconut',     test: () => /coconut|nariyal|thengai/.test(m) },
    { intent: 'sesame',      test: () => /sesame|til|gingelly|nallennai/.test(m) },
    { intent: 'groundnut',   test: () => /groundnut|peanut|palli|verkadalai/.test(m) },
    { intent: 'castor',      test: () => /castor|arandi/.test(m) },
    // Brand before order (mozhi oil could match order tracker)
    { intent: 'brand',       test: () => /about mozhi|about you|who are you|your story|where.*from|mozhi oil story|mozi trader/.test(m) },
    // Greetings
    { intent: 'greeting',    test: () => /^(hi|hello|hey|namaste|vanakkam|good morning|good afternoon|good evening|hai|hii)\b/.test(m) || (m.length < 15 && /^(hi|hello|hey)/.test(m)) },
    // Orders
    { intent: 'order_list',  test: () => /my orders|all orders|order history|past orders|recent orders|previous orders/.test(m) },
    { intent: 'order_track', test: () => /my order|track|order status|where is|dispatched|out for delivery|delivered|moz[a-z0-9]{4,}/i.test(m) || (/order|package|parcel/.test(m) && /track|status|where|check|update/.test(m)) },
    // Logistics
    { intent: 'shipping',    test: () => /ship|dispatch|how long|how many days|when.*arrive|logistics|courier/.test(m) && !/return|refund/.test(m) },
    { intent: 'refund',      test: () => /refund|return|replace|exchange|broken|damaged|wrong item|bad quality|cancel/.test(m) },
    { intent: 'payment',     test: () => /\bpay\b|payment|\bcod\b|cash on delivery|razorpay|\bupi\b|net banking|online pay|failed payment/.test(m) },
    { intent: 'discount',    test: () => /discount|promo|coupon|\bdeal\b|10%|first.?order discount|new customer offer/.test(m) || (/offer/.test(m) && !/shipping offer/.test(m)) },
    // Knowledge
    { intent: 'cold_press',  test: () => /cold.?press|mara chekku|wood.?press|chekku|traditional method|how.*made|extraction/.test(m) },
    { intent: 'health',      test: () => /\bhealth|benefit|nutrition|vitamin|antioxidant|good for body|why.*oil|is it healthy|heart health|immunity/.test(m) },
    { intent: 'storage',     test: () => /store|storage|expire|shelf life|how long.*keep|solidif|refrigerat/.test(m) },
    { intent: 'cooking_tip', test: () => /how.*cook|cooking tip|biryani|\bfry\b|south indian|tadka|tempering|hair care|skin care|\bmassage\b|ayurveda/.test(m) },
    { intent: 'recommend',   test: () => /which oil|recommend|suggest|best for|which.*buy|which.*order|use.*oil/.test(m) },
    { intent: 'products',    test: () => /products|\boils\b|what.*sell|your oils|all oil|\brange\b|catalog|price list|how much|\bcost\b/.test(m) },
    { intent: 'contact',     test: () => /contact|\bwhatsapp\b|\bphone\b|\bemail\b|\bcall\b|speak.*(human|person|someone|team|to you)|talk.*person|\bagent\b|support team/.test(m) },
  ];
  for (const c of checks) { if (c.test()) return c.intent; }
  return 'fallback';
}

// ─── SMART REPLY BUILDER ─────────────────────────────────────────────────────
function buildSupportReply(msg, user, orders) {
  const m = msg.toLowerCase().trim();
  const name = user.name?.split(' ')[0] || 'there';
  const intent = detectIntent(m);
  const hasOrders = orders.length > 0;

  if (intent === 'greeting') {
    if (hasOrders) {
      const latest = orders[0];
      const emoji = { Processing:'⏳', Dispatched:'📦', 'Out for Delivery':'🚚', Delivered:'✅', Cancelled:'❌' };
      return `Hello ${name}! 👋 Welcome back!\n\nYour latest order **${latest.orderId}** is ${emoji[latest.status]||'📦'} **${latest.status}**.\n\nHow can I help you today?\n• 📦 Track orders\n• 🌿 Product questions\n• 🚚 Delivery info\n• 🎁 Offers & discounts`;
    }
    return `Hello ${name}! 👋 Welcome to **Mozhi Oil Support**!\n\nI'm your personal assistant for all things Mozhi. I can help with:\n\n• 📦 **Orders** — track, status, updates\n• 🌿 **Products** — oils, benefits, tips\n• 🎁 **Offers** — your 10% first-order discount\n• 🚚 **Shipping** — delivery times & charges\n• 🔄 **Returns** — refund & replacement\n\nWhat brings you here today?`;
  }

  if (intent === 'order_track' || intent === 'order_list') {
    if (!hasOrders) {
      return `${name}, I don't see any orders on your account yet! 🛒\n\nOnce you place an order, I can track it for you here in real time.\n\n✨ As a new customer, you get **10% off your first order** — automatically applied at checkout!\n\nReady to browse our oils?`;
    }
    const emoji = { Processing:'⏳', Dispatched:'📦', 'Out for Delivery':'🚚', Delivered:'✅', Cancelled:'❌' };
    const lines = orders.slice(0, 3).map(o =>
      `${emoji[o.status]||'📦'} **${o.orderId}** — ${o.status}\n   ₹${o.total.toLocaleString('en-IN')} · ${new Date(o.createdAt).toLocaleDateString('en-IN',{day:'numeric',month:'short'})}${o.discountApplied?' · 🎁 Discount applied':''}`
    ).join('\n\n');
    const latest = orders[0];
    let hint = '';
    if (latest.status === 'Processing') hint = '\n\n⏳ Being freshly pressed and packed — usually 2–4 hours before dispatch!';
    else if (latest.status === 'Dispatched') hint = '\n\n📦 On its way! Expected in 2–5 days depending on your location.';
    else if (latest.status === 'Out for Delivery') hint = '\n\n🚚 **Out for delivery today!** Keep your phone handy.';
    else if (latest.status === 'Delivered') hint = '\n\n✅ Delivered! Enjoying your Mozhi Oil? If anything was wrong, let us know within 48 hours.';
    return `${name}, here are your recent orders:\n\n${lines}${hint}\n\nFor live courier updates, WhatsApp us at **+91 72003 70102**.`;
  }

  if (intent === 'shipping') {
    return `Here\'s our delivery info, ${name}! 🚚\n\n**Delivery Times:**\n• Chennai city: Same-day or next-day\n• Tamil Nadu: 1–3 business days\n• Metro cities (Bangalore, Mumbai, Delhi): 3–5 days\n• Other cities & towns: 5–7 business days\n• Remote areas & North-East: 7–10 days\n\n**Charges:**\n• Orders **above ₹500** → FREE delivery 🎉\n• Orders below ₹500 → ₹50 flat charge\n\n**Processing time:** 2–4 hours (your oil is freshly pressed when you order!)\n\nHave an order to track? Share your Order ID and I\'ll check right away!`;
  }

  if (intent === 'refund') {
    const ref = hasOrders ? `\n\nYour latest order: **${orders[0].orderId}** (${orders[0].status})` : '';
    return `${name}, your satisfaction is our promise! 🌿\n\n**Return Policy:**\n• Damaged or wrong item → contact within **48 hours**\n• Quality concern → contact within **3 days**\n• Provide: Order ID + photo of issue\n\n**Resolution:**\n• Free replacement dispatched, OR\n• Full refund in 3–5 business days (original payment method)\n• COD orders → refund via UPI/bank transfer\n\n**Contact:**\n📱 WhatsApp: **+91 72003 70102**\n✉️ mozitraderspeomar@gmail.com${ref}\n\nTap the WhatsApp button below — we\'ll sort it right away!`;
  }

  if (intent === 'payment') {
    return `${name}, here are our payment options! 💳\n\n**Cash on Delivery (COD)**\n• Pay cash when your order arrives\n• Available pan-India, no extra charge\n\n**Online Payment via Razorpay**\n• UPI (PhonePe, GPay, Paytm, BHIM)\n• Debit & Credit Cards\n• Net Banking\n• 256-bit SSL encrypted — 100% secure\n\n**Failed payment?** You were NOT charged. Try again or switch to COD.\n\nAny other payment questions?`;
  }

  if (intent === 'discount') {
    const used = orders.some(o => o.discountApplied);
    if (used) {
      return `${name}, you\'ve already used your **10% first-order discount** — great call! 🎁\n\nFor future savings, follow us on **WhatsApp (+91 72003 70102)** for seasonal deals and festive offers. We reward loyal customers! 🌿`;
    }
    if (hasOrders) {
      return `Great news, ${name}! 🎁 Your **10% first-order discount** is still available!\n\n• Applied **automatically** at checkout\n• Make sure you\'re **logged in** when ordering\n• Works on your very first order — no code needed!\n\nReady to order? The discount will appear automatically!`;
    }
    return `Welcome, ${name}! 🎁 Here are our current offers:\n\n**🌟 First-Order Discount: 10% OFF**\n• Register & log in before ordering\n• Applied automatically at checkout — no code needed!\n\n**🚚 Free Delivery**\n• On all orders above ₹500\n\n**🎊 Seasonal Offers**\n• Festive bundles (Diwali, Pongal, Onam)\n• Follow WhatsApp for exclusive flash deals\n\nWant to place your first order and save 10%? 😊`;
  }

  if (intent === 'coconut') {
    const p = KB.products.coc;
    return `${name}, our **${p.name}** is a bestseller! 🥥\n\n**Price:** ${p.price}\n**Best for:** ${p.use}\n\n**Why it\'s special:**\n${p.benefit}\n\n**💡 Tip:** ${p.tip}\n\nAvailable in 500ml and 1L. Want to add it to your cart?`;
  }

  if (intent === 'sesame') {
    const p = KB.products.ses;
    return `${name}, our **${p.name}** (Nallennai / Gingelly Oil) is a Tamil kitchen staple! 🌾\n\n**Price:** ${p.price}\n**Best for:** ${p.use}\n\n**Why it\'s special:**\n${p.benefit}\n\n**💡 Tip:** ${p.tip}\n\nAvailable in 500ml and 1L!`;
  }

  if (intent === 'groundnut') {
    const p = KB.products.gn;
    return `${name}, our **${p.name}** (Peanut / Verkadalai Ennai) is perfect for everyday cooking! 🥜\n\n**Price:** ${p.price}\n**Best for:** ${p.use}\n\n**Why it\'s special:**\n${p.benefit}\n\n**💡 Tip:** ${p.tip}\n\nAvailable in 500ml and 1L — our most affordable option!`;
  }

  if (intent === 'castor') {
    const p = KB.products.cas;
    return `${name}, our **${p.name}** (Arandi Oil) is amazing for hair and skin! 💆\n\n**Price:** ${p.price}\n**Best for:** ${p.use}\n\n**Why it\'s special:**\n${p.benefit}\n\n**💡 Tip:** ${p.tip}\n\nFor pricing, WhatsApp us at **+91 72003 70102**!`;
  }

  if (intent === 'cold_press') {
    return `Great question, ${name}! Here\'s what makes Mozhi special: 🪵\n\n**Cold-pressed (Mara Chekku)** = seeds crushed in a wooden press at room temperature — no heat, no chemicals.\n\n**Why it matters:**\n• ✅ **All nutrients intact** — heat destroys vitamins & antioxidants\n• ✅ **Full natural flavour** — aroma and taste preserved\n• ✅ **No hexane** — conventional oils use chemical solvents\n• ✅ **Up to 3× more antioxidants** vs refined oils\n• ✅ **No bleaching or deodorising** — just pure oil\n\n**Our process:**\nFarm seeds → Sun-dried & cleaned → Wooden chekku press → Natural filtering → Bottled fresh → Shipped to you\n\nRefined oils are stripped of everything good. Cold-pressed oils are just seeds → oil. That\'s it!`;
  }

  if (intent === 'health') {
    return `${name}, switching to cold-pressed oils is one of the best health decisions! 🌿\n\n**Health benefits by oil:**\n🥥 **Coconut** — Lauric acid boosts immunity, great for thyroid health\n🌾 **Sesame** — Anti-inflammatory, supports joint health, rich in Vitamin E\n🥜 **Groundnut** — Heart-healthy fats, high smoke point (no oxidation when cooking)\n💆 **Castor** — Ricinoleic acid promotes hair growth and skin repair\n\n**By health goal:**\n• Heart health → Groundnut or Sesame Oil\n• Immunity → Coconut Oil\n• Joint pain → Sesame Oil (massage)\n• Hair growth → Coconut + Castor Oil\n• Skin nourishment → Coconut Oil\n• General wellness → Sesame Oil (Ayurveda)\n\nWant a specific recommendation? Tell me your health goal!`;
  }

  if (intent === 'storage') {
    return `Here\'s how to keep your Mozhi Oils fresh, ${name}! 🫙\n\n• Store in a **cool, dry place** away from direct sunlight\n• Keep bottle **tightly capped** after use\n• **Shelf life**: 6–12 months from pressing date\n• **Coconut oil** solidifies below 24°C — normal, just warm gently\n• **Don\'t refrigerate** — condensation affects flavour\n• Buy **500ml bottles** if you use oil slowly (fresher!)\n\n**Signs oil has gone bad:**\n• Rancid or paint-like smell (not natural/nutty)\n• Unusually bitter taste\n\nIf in doubt, WhatsApp us — we stand behind our quality!`;
  }

  if (intent === 'recommend') {
    const match = Object.entries(KB.cooking).find(([k]) => m.includes(k));
    if (match) {
      return `For **${match[0]}**, I\'d recommend: **${match[1]}** 🌿\n\n**Our full range:**\n• 🥥 Coconut Oil — ₹220/500ml · ₹420/1L\n• 🌾 Sesame Oil — ₹180/500ml · ₹340/1L\n• 🥜 Groundnut Oil — ₹130/500ml · ₹250/1L\n• 💆 Castor Oil — Contact for price\n\nAll 100% cold-pressed. Which would you like to order?`;
    }
    return `${name}, let me help you pick the right oil! 🌿\n\n**By cooking style:**\n• Deep frying → **Groundnut Oil** (high smoke point)\n• Everyday cooking → **Groundnut or Sesame Oil**\n• South Indian recipes → **Sesame Oil** (authentic flavour)\n• Coconut-based curries → **Coconut Oil**\n\n**For hair & skin:**\n• Daily scalp nourishment → **Coconut Oil**\n• Hair growth & thickness → **Castor Oil**\n• Skin moisturiser → **Coconut Oil**\n• Ayurvedic massage → **Sesame Oil**\n\nTell me what you cook most (or your hair/skin goal) and I\'ll personalise my pick! 😊`;
  }

  if (intent === 'brand') {
    return `${name}, here\'s the Mozhi story! 🌿\n\n**MOZHI OIL** was born in Chennai with one belief — your family deserves oil as pure as the farmer who grew it.\n\nWe saw most commercial oils are chemically extracted, heat-processed, and stripped of nutrition. We decided to do it differently.\n\n**What makes us different:**\n🪵 **Mara Chekku method** — traditional wooden cold-press\n🌾 **Direct from farmers** — Tamil Nadu seeds, no middlemen\n🚫 **Zero additives** — no chemicals, no preservatives\n🍶 **Pressed fresh** — when you order, not months ago\n\n📍 Chennai, Tamil Nadu\n📞 +91 72003 70102\n✉️ mozitraderspeomar@gmail.com\n\nThank you for choosing honest, traditional oil! 🙏`;
  }

  if (intent === 'products') {
    return `${name}, here\'s our complete cold-pressed range! 🌿\n\n🥥 **Coconut Oil**\n   ₹220 (500ml) · ₹420 (1L)\n   Cooking · Hair · Skin\n\n🌾 **Sesame Oil** (Gingelly / Nallennai)\n   ₹180 (500ml) · ₹340 (1L)\n   Tamil cooking · Ayurveda · Massage\n\n🥜 **Groundnut Oil** (Peanut)\n   ₹130 (500ml) · ₹250 (1L)\n   Deep frying · Everyday cooking\n\n💆 **Castor Oil**\n   Contact for price\n   Hair growth · Skin · Lashes\n\n✨ All **100% cold-pressed** — Mara Chekku method.\n🎁 **New customers get 10% off** automatically!\n🚚 **Free delivery** above ₹500.\n\nWhich oil can I tell you more about?`;
  }

  if (intent === 'contact') {
    return `${name}, here\'s how to reach our team! 📞\n\n**📱 WhatsApp (Fastest response)**\n+91 72003 70102\n→ Tap the WhatsApp button below!\n\n**✉️ Email**\nmozitraderspeomar@gmail.com\n(Response within 24 hours)\n\n**⏰ Hours**\nMon–Sat: 9 AM – 7 PM IST\n\n**📍 Location**\nChennai, Tamil Nadu, India\n(Walk-in pickup available — call ahead!)\n\nWe typically respond on WhatsApp within 15 minutes during business hours!`;
  }

  if (intent === 'cooking_tip') {
    const match = Object.entries(KB.cooking).find(([k]) => m.includes(k));
    if (match) {
      return `For **${match[0]}**, ${name} — here\'s what I\'d recommend: 🌿\n\n**Best oil:** ${match[1]}\n\n**Quick tip:** Cold-pressed oils have stronger natural flavour than refined — use slightly less than you normally would. Your dishes will taste incredible!\n\nAnything else I can help with?`;
    }
    return `Here are my top cooking tips for Mozhi Oils, ${name}! 🍳\n\n**By heat level:**\n• High heat (frying, searing) → **Groundnut Oil**\n• Medium heat (sautéing, tadka) → **Sesame or Coconut Oil**\n• No heat (dressings, dips) → Any of our oils\n\n**South Indian cooking:**\n• Tadka/tempering → Sesame Oil (nallennai)\n• Rice dishes → Sesame Oil (authentic flavour)\n• Curries → Coconut Oil\n• Frying → Groundnut Oil\n\n**Hair & skin:**\n• Daily scalp massage → Coconut Oil (warm slightly)\n• Hair growth → Castor Oil (mix with coconut)\n• Skin after shower → Coconut Oil (apply on damp skin)\n\nWhat are you cooking? I can give you a more specific tip!`;
  }

  // Fallback
  const contextHint = hasOrders
    ? `\n\nI can see you have **${orders.length} order${orders.length > 1 ? 's' : ''}** with us. Want me to check on them?`
    : `\n\n✨ As a new customer, you get **10% off your first order** automatically at checkout!`;
  return `${name}, I\'d love to help — could you be more specific? 🌿\n\nHere\'s what I can answer:\n\n• 📦 **Orders** — "Track my order" / "Where is my package?"\n• 🌿 **Products** — "Tell me about sesame oil" / "Which oil for frying?"\n• 🏥 **Health** — "Benefits of coconut oil" / "Is it healthy?"\n• 🚚 **Shipping** — "How long does delivery take?"\n• 🎁 **Offers** — "Do you have discounts?"\n• 🔄 **Returns** — "I want a refund"\n• 🏪 **About us** — "Tell me about Mozhi Oil"${contextHint}\n\nOr tap **WhatsApp** to speak directly with our team!`;
}


// ─── HEALTH CHECK ────────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    time: new Date().toLocaleString('en-IN')
  });
});

// ─── Serve index.html for all non-API routes ─────────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`\n🚀 MOZHI OIL Server running on port ${PORT}`);
  console.log(`👉 Open: http://localhost:${PORT}`);
  console.log(`📋 Health: http://localhost:${PORT}/api/health\n`);
});