const PRODUCT_STORAGE_KEY = 'guide_glow_products';
const ORDER_STORAGE_KEY = 'guide_glow_orders';
const MAX_IMAGE_BYTES = 1024 * 1024;
const MAX_CART_QUANTITY = 99;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

function showAppNotice(message) {
    const notice = document.getElementById('app-notice');
    const text = notice?.querySelector('p');
    if (!notice || !text) return;
    text.textContent = message;
    notice.classList.remove('hidden');
}

function clearAppNotice() {
    const notice = document.getElementById('app-notice');
    if (notice) notice.classList.add('hidden');
}

async function getApiError(response, fallback) {
    try {
        const body = await response.json();
        if (typeof body.error === 'string') return body.error;
    } catch (error) {
        console.error('The API returned an unreadable error response:', error);
    }
    return fallback;
}

function safeImageSource(value) {
    if (typeof value !== 'string' || value.length > MAX_IMAGE_BYTES * 1.5 + 4096) return '';
    if (/^data:image\/(?:jpeg|png|webp|gif);base64,[a-z0-9+/]+=*$/i.test(value)) return value;
    try {
        const url = new URL(value);
        return url.protocol === 'https:' ? url.href : '';
    } catch {
        return '';
    }
}

function isValidProduct(product) {
    return product !== null
        && typeof product === 'object'
        && typeof product.id === 'string'
        && product.id.length > 0
        && product.id.length <= 100
        && typeof product.name === 'string'
        && product.name.length <= 100
        && typeof product.desc === 'string'
        && product.desc.length <= 500
        && Number.isFinite(product.price)
        && product.price >= 0
        && Boolean(safeImageSource(product.image));
}

function isValidOrder(order) {
    return order !== null
        && typeof order === 'object'
        && typeof order.id === 'string'
        && order.id.length <= 100
        && typeof order.location === 'string'
        && order.location.length <= 300
        && typeof order.status === 'string'
        && Number.isFinite(order.total)
        && order.total >= 0
        && typeof order.date === 'string'
        && Number.isFinite(Date.parse(order.date))
        && Array.isArray(order.items)
        && order.items.length <= 100
        && order.items.every(item => item !== null
            && typeof item === 'object'
            && typeof item.name === 'string'
            && item.name.length <= 100
            && Number.isFinite(item.price)
            && item.price >= 0
            && Number.isInteger(item.quantity)
            && item.quantity >= 1
            && item.quantity <= MAX_CART_QUANTITY);
}

function readStoredArray(key, validateItem) {
    try {
        const stored = localStorage.getItem(key);
        if (stored === null) return [];
        const parsed = JSON.parse(stored);
        if (!Array.isArray(parsed)) throw new TypeError('Expected a list in browser storage.');
        const validItems = parsed.filter(validateItem).slice(0, 100);
        if (validItems.length !== parsed.length) {
            showAppNotice('Some invalid or excess saved entries were ignored on this device.');
        }
        return validItems;
    } catch (error) {
        console.error(`Unable to read ${key} from browser storage:`, error);
        showAppNotice('Saved data on this device could not be read. The store is running with an empty local list.');
        return [];
    }
}

function saveStoredValue(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
        clearAppNotice();
        return true;
    } catch (error) {
        console.error(`Unable to save ${key} to browser storage:`, error);
        showAppNotice('This browser could not save the change. Free up browser storage or use another device.');
        return false;
    }
}

const demoProductIds = new Set(['p1', 'p2', 'p3', 'p4']);
const storedProducts = readStoredArray(PRODUCT_STORAGE_KEY, isValidProduct);
let products = storedProducts.filter(product => !demoProductIds.has(product.id));
if (products.length !== storedProducts.length) saveStoredValue(PRODUCT_STORAGE_KEY, products);

let cart = [];
let orders = readStoredArray(ORDER_STORAGE_KEY, isValidOrder);
let tempBase64Image = '';
let isCheckoutInProgress = false;

function setupEventHandlers() {
    document.addEventListener('click', event => {
        if (!(event.target instanceof Element)) return;
        const actionTarget = event.target.closest('[data-action]');
        if (!actionTarget) return;
        const { action, productId, orderId } = actionTarget.dataset;
        switch (action) {
            case 'home': switchMainView('store'); break;
            case 'history': switchMainView('history'); break;
            case 'open-new-products': openNewProductModal(); break;
            case 'close-new-products': closeNewProductModal(); break;
            case 'toggle-cart': toggleCart(); break;
            case 'admin-toggle': handleAdminButtonClick(); break;
            case 'admin-login': dancingcard(); break;
            case 'close-admin-login': closingcardermodel(); break;
            case 'checkout': checkoutOrder(); break;
            case 'clear-orders': clearAllOrders(); break;
            case 'add-to-cart': addToCart(productId); break;
            case 'remove-from-cart': removeFromCart(productId); break;
            case 'delete-order': deleteOrder(orderId); break;
        }
    });

    document.addEventListener('keydown', event => {
        if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof HTMLElement
            && event.target.matches('[data-action="home"]')) {
            event.preventDefault();
            switchMainView('store');
        }
        if (event.key === 'Enter' && event.target?.id === 'carder-slot') dancingcard();
    });

    document.addEventListener('change', event => {
        if (!(event.target instanceof HTMLInputElement)) return;
        if (event.target.id === 'prod-file-input' || event.target.id === 'prod-camera-input') {
            previewSelectedImage(event);
        } else if (event.target.dataset.action === 'update-quantity') {
            updateItemQuantity(event.target.dataset.productId, event.target.value);
        }
    });

    document.getElementById('add-product-form')?.addEventListener('submit', handleAddNewProduct);
}

document.addEventListener('DOMContentLoaded', () => {
    setupEventHandlers();
    renderProducts();
    updateCartUI();
    renderAdminOrders();
    renderHistoryOrders();
    checkNewProductAlert();
});

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
}

function checkNewProductAlert() {
    let lastSeenCount = 4;
    try {
        lastSeenCount = Number(localStorage.getItem('guide_glow_seen_count') || 4);
        if (!Number.isFinite(lastSeenCount)) lastSeenCount = 4;
    } catch (error) {
        console.error('Unable to read the new-product marker:', error);
    }
    const badge = document.getElementById('new-product-badge');
    if (products.length > lastSeenCount && badge) {
        badge.classList.remove('hidden');
    } else if (badge) {
        badge.classList.add('hidden');
    }
}

function openNewProductModal() {
    try {
        localStorage.setItem('guide_glow_seen_count', String(products.length));
    } catch (error) {
        console.error('Unable to update the new-product marker:', error);
    }
    checkNewProductAlert();
    const container = document.getElementById('latest-drop-content');
    if (container) {
        container.innerHTML = products.slice(0, 3).map(p => `
            <div class="flex items-center gap-3 bg-slate-800/60 p-3 rounded-xl border border-slate-700">
                <img src="${escapeHTML(safeImageSource(p.image))}" alt="${escapeHTML(p.name)}" class="w-14 h-14 object-cover rounded-lg border border-slate-600">
                <div class="space-y-1">
                    <div class="flex items-center justify-between">
                        <span class="text-xs font-bold text-white">${escapeHTML(p.name)}</span>
                        <span class="text-xs font-mono font-bold text-amber-400">$${Number(p.price).toFixed(2)}</span>
                    </div>
                    <p class="text-[11px] text-slate-400 line-clamp-1">${escapeHTML(p.desc)}</p>
                </div>
            </div>
        `).join('');
    }
    document.getElementById('new-product-modal').classList.remove('hidden');
}

function closeNewProductModal() {
    document.getElementById('new-product-modal').classList.add('hidden');
}

function previewSelectedImage(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.has(file.type) || file.size > MAX_IMAGE_BYTES) {
        event.target.value = '';
        showAppNotice('Choose a JPEG, PNG, WebP, or GIF image up to 1 MB.');
        return;
    }
    const reader = new FileReader();
    reader.onload = function(e) {
        const imageSource = safeImageSource(e.target.result);
        if (!imageSource) {
            showAppNotice('This image could not be prepared. Please choose another image.');
            return;
        }
        tempBase64Image = imageSource;
        const wrapper = document.getElementById('image-preview-wrapper');
        const imgTag = document.getElementById('preview-img-tag');
        if (wrapper && imgTag) {
            imgTag.src = tempBase64Image;
            wrapper.classList.remove('hidden');
        }
    };
    reader.onerror = function() {
        showAppNotice('This image could not be read. Please choose another image.');
    };
    reader.readAsDataURL(file);
}

function renderProducts() {
    const grid = document.getElementById('product-grid');
    const countEl = document.getElementById('product-count');
    if (countEl) countEl.innerText = `${products.length} items`;
    if (!grid) return;

    if (products.length === 0) {
        grid.innerHTML = `
            <div class="col-span-full rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center">
                <p class="text-sm font-semibold text-slate-300">No products available yet.</p>
                <p class="mt-2 text-xs text-slate-500">Please check back soon.</p>
            </div>
        `;
        return;
    }

    grid.innerHTML = products.map(p => `
        <div class="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden group hover:border-slate-700 transition flex flex-col">
            <div class="h-64 overflow-hidden bg-slate-800 relative">
                <img src="${escapeHTML(safeImageSource(p.image))}" alt="${escapeHTML(p.name)}" loading="lazy" class="w-full h-full object-cover group-hover:scale-105 transition duration-500">
                <span class="absolute top-3 right-3 bg-slate-950/70 backdrop-blur-md px-3 py-1 rounded-full text-xs font-mono font-bold text-amber-400 border border-slate-700">
                    $${Number(p.price).toFixed(2)}
                </span>
            </div>
            <div class="p-5 flex flex-col flex-grow justify-between space-y-4">
                <div class="space-y-1">
                    <h4 class="font-bold text-white tracking-tight">${escapeHTML(p.name)}</h4>
                    <p class="text-xs text-slate-400 leading-relaxed">${escapeHTML(p.desc)}</p>
                </div>
                <button data-action="add-to-cart" data-product-id="${escapeHTML(p.id)}" class="w-full bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-white font-semibold py-2.5 rounded-xl text-xs transition flex items-center justify-center gap-2 border border-slate-700 hover:border-amber-500">
                    <i class="fa-solid fa-plus"></i> Add to Bag
                </button>
            </div>
        </div>
    `).join('');
}

function handleAddNewProduct(event) {
    event.preventDefault();
    const nameInput = document.getElementById('new-prod-name');
    const priceInput = document.getElementById('new-prod-price');
    const descInput = document.getElementById('new-prod-desc');
    if (!nameInput || !priceInput || !descInput) return;

    if (!tempBase64Image) {
        alert("Please upload an image or take a photo with your camera first!");
        return;
    }

    const name = nameInput.value.trim();
    const description = descInput.value.trim();
    const price = Number(priceInput.value);
    if (!name || name.length > 100 || !description || description.length > 500
        || !Number.isFinite(price) || price < 0 || price > 1000000) {
        showAppNotice('Enter a product name up to 100 characters, a description up to 500 characters, and a valid price.');
        return;
    }

    if (products.length >= 100) {
        showAppNotice('This browser-based catalog is limited to 100 products.');
        return;
    }

    const newProduct = {
        id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name,
        price,
        image: tempBase64Image,
        desc: description
    };

    const updatedProducts = [newProduct, ...products];
    if (!saveStoredValue(PRODUCT_STORAGE_KEY, updatedProducts)) return;
    products = updatedProducts;

    nameInput.value = '';
    priceInput.value = '';
    descInput.value = '';
    tempBase64Image = '';
    document.getElementById('image-preview-wrapper').classList.add('hidden');
    document.getElementById('add-product-form').reset();

    renderProducts();
    checkNewProductAlert();
}

function addToCart(productId) {
    const product = products.find(p => p.id === productId);
    if (!product) return;
    const existing = cart.find(item => item.id === productId);
    if (existing) {
        if (existing.quantity >= MAX_CART_QUANTITY) {
            showAppNotice(`You can add up to ${MAX_CART_QUANTITY} of one item.`);
            return;
        }
        existing.quantity += 1;
    } else {
        if (cart.length >= 10) {
            showAppNotice('A WhatsApp order can contain up to 10 different products.');
            return;
        }
        cart.push({ ...product, quantity: 1 });
    }
    updateCartUI();
    toggleCart(true);
}

function updateCartUI() {
    const badge = document.getElementById('cart-badge');
    const container = document.getElementById('cart-items');
    const totalEl = document.getElementById('cart-total');
    if (!badge || !container || !totalEl) return;

    const totalCount = cart.reduce((sum, item) => sum + item.quantity, 0);
    const totalPrice = cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);

    if (totalCount > 0) {
        badge.innerText = totalCount;
        badge.classList.remove('hidden');
    } else {
        badge.classList.add('hidden');
    }

    totalEl.innerText = `$${totalPrice.toFixed(2)}`;

    if (cart.length === 0) {
        container.innerHTML = `<div class="text-center py-12 text-slate-500 font-mono text-xs">Your shopping bag is empty</div>`;
        return;
    }

    container.innerHTML = cart.map(item => `
        <div class="pt-4 first:pt-0 flex items-center justify-between gap-4">
            <div class="flex items-center gap-3">
                <img src="${escapeHTML(safeImageSource(item.image))}" alt="${escapeHTML(item.name)}" class="w-10 h-10 object-cover rounded-lg border border-slate-700">
                <div class="space-y-0.5">
                    <h5 class="text-xs font-bold text-white">${escapeHTML(item.name)}</h5>
                    <p class="text-xs text-amber-400 font-mono">$${Number(item.price).toFixed(2)} each</p>
                </div>
            </div>
            <div class="flex items-center gap-2">
                <input type="number" min="1" max="${MAX_CART_QUANTITY}" value="${item.quantity}" data-action="update-quantity" data-product-id="${escapeHTML(item.id)}" class="w-14 bg-slate-800 border border-slate-700 text-xs text-white rounded-lg px-2 py-1.5 text-center font-mono">
                <button data-action="remove-from-cart" data-product-id="${escapeHTML(item.id)}" class="p-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 rounded-lg transition"><i class="fa-solid fa-trash text-xs"></i></button>
            </div>
        </div>
    `).join('');
}

function updateItemQuantity(productId, newQty) {
    const qty = Number(newQty);
    const item = cart.find(i => i.id === productId);
    if (!item) return;
    if (!Number.isInteger(qty) || qty <= 0) {
        cart = cart.filter(i => i.id !== productId);
    } else {
        item.quantity = Math.min(qty, MAX_CART_QUANTITY);
    }
    updateCartUI();
}

function removeFromCart(productId) {
    cart = cart.filter(i => i.id !== productId);
    updateCartUI();
}

function toggleCart(forceOpen = false) {
    const drawer = document.getElementById('cart-drawer');
    if (!drawer) return;
    if (forceOpen) {
        drawer.classList.remove('hidden');
    } else {
        drawer.classList.toggle('hidden');
    }
}

async function checkoutOrder() {
    const locationInput = document.getElementById('delivery-location');
    const location = locationInput ? locationInput.value.trim() : '';

    if (isCheckoutInProgress) return;
    if (cart.length === 0 || !location || location.length > 300) {
        alert('Add at least one item and enter a delivery location (up to 300 characters).');
        return;
    }

    const whatsappWindow = window.open('about:blank', '_blank');
    if (!whatsappWindow) {
        alert('Please allow pop-ups to place an order through WhatsApp.');
        return;
    }

    const orderCart = cart.map(item => ({ ...item }));
    isCheckoutInProgress = true;
    const checkoutButton = document.querySelector('[data-action="checkout"]');
    const cartDrawer = document.getElementById('cart-drawer');
    if (checkoutButton) checkoutButton.disabled = true;
    if (cartDrawer) cartDrawer.inert = true;

    let whatsappPhone;
    try {
        const configResponse = await fetch('/api/store-config', { cache: 'no-store' });
        if (!configResponse.ok) {
            throw new Error('Store contact settings are unavailable.');
        }
        const config = await configResponse.json();
        if (typeof config.whatsappPhone !== 'string' || !/^\d{8,15}$/.test(config.whatsappPhone)) {
            throw new Error('The store contact number is not configured correctly.');
        }
        whatsappPhone = config.whatsappPhone;
    } catch (error) {
        whatsappWindow.close();
        console.error('Unable to load store contact settings:', error);
        alert('Unable to load the store WhatsApp contact. Please try again later.');
        return;
    } finally {
        isCheckoutInProgress = false;
        if (checkoutButton) checkoutButton.disabled = false;
        if (cartDrawer) cartDrawer.inert = false;
    }

    const totalPrice = orderCart.reduce((sum, item) => sum + (item.price * item.quantity), 0);
    if (!Number.isFinite(totalPrice)) {
        whatsappWindow.close();
        showAppNotice('The cart total is invalid. Remove the affected item and try again.');
        return;
    }
    const orderId = `ORD-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

    const newOrder = {
        id: orderId,
        items: orderCart.map(({ id, name, price, quantity }) => ({ id, name, price, quantity })),
        total: totalPrice,
        location: location,
        status: 'Processing',
        date: new Date().toISOString()
    };

    const updatedOrders = [newOrder, ...orders].slice(0, 100);
    if (saveStoredValue(ORDER_STORAGE_KEY, updatedOrders)) orders = updatedOrders;

    let waMessage = `*New Order: Guide Glow Collection*\n\n📋 *Order ID:* ${orderId}\n📍 *Location:* ${location}\n\n🛍️ *Items:*\n`;
    orderCart.forEach(item => {
        waMessage += `• ${item.quantity}x ${item.name} ($${(item.price * item.quantity).toFixed(2)})\n`;
    });
    waMessage += `\n💰 *Total:* $${totalPrice.toFixed(2)}`;

    try {
        whatsappWindow.location.href = `https://wa.me/${whatsappPhone}?text=${encodeURIComponent(waMessage)}`;
    } catch (error) {
        whatsappWindow.close();
        console.error('Unable to open the WhatsApp order link:', error);
        alert('Unable to open WhatsApp. Please try again or contact the store directly.');
        return;
    }

    cart = [];
    if (locationInput) locationInput.value = '';
    updateCartUI();
    toggleCart();
    renderAdminOrders();
    renderHistoryOrders();
}

let isAdmin = false;

function switchMainView(viewName) {
    document.getElementById('store-view').classList.add('hidden');
    document.getElementById('admin-view').classList.add('hidden');
    document.getElementById('history-view').classList.add('hidden');
    isAdmin = false;
    document.getElementById('view-text').innerText = 'Admin Panel';
    document.getElementById('view-icon').className = 'fa-solid fa-lock';

    if (viewName === 'store') {
        document.getElementById('store-view').classList.remove('hidden');
    } else if (viewName === 'history') {
        document.getElementById('history-view').classList.remove('hidden');
        renderHistoryOrders();
    }
}

async function handleAdminButtonClick() {
    if (isAdmin) {
        try {
            const response = await fetch('/api/admin-auth', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'logout' })
            });
            if (!response.ok) {
                throw new Error('Admin sign-out failed.');
            }
            toggleAdminView();
        } catch (error) {
            console.error('Unable to sign out of admin:', error);
            alert('Unable to sign out. Please try again.');
        }
    } else {
        try {
            const response = await fetch('/api/admin-auth', { cache: 'no-store' });
            if (!response.ok) {
                throw new Error(await getApiError(response, 'The admin API is unavailable. Confirm the Vercel deployment includes the API functions.'));
            }
            const session = await response.json();
            if (session.authenticated) {
                toggleAdminView();
                return;
            }
        } catch (error) {
            console.error('Unable to check admin session:', error);
            alert(`Admin sign-in is unavailable: ${error.message}`);
            return;
        }

        document.getElementById('carder-model').classList.remove('hidden');
        document.getElementById('carder-slot').value = '';
        document.getElementById('carder-slot').focus();
    }
}

function closingcardermodel() {
    document.getElementById('carder-model').classList.add('hidden');
}

async function dancingcard() {
    const passwordInput = document.getElementById('carder-slot').value;
    try {
        const response = await fetch('/api/admin-auth', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'login', password: passwordInput })
        });
        if (response.status === 401) {
            alert('Incorrect password.');
            return;
        }
        if (!response.ok) {
            throw new Error(await getApiError(response, 'The admin API is unavailable. Confirm the Vercel deployment includes the API functions.'));
        }
        const result = await response.json();
        if (!result.authenticated) {
            throw new Error('Admin authentication was not confirmed.');
        }
        closingcardermodel();
        toggleAdminView();
    } catch (error) {
        console.error('Unable to authenticate admin:', error);
        alert(`Admin sign-in is unavailable: ${error.message}`);
    }
}

function toggleAdminView() {
    isAdmin = !isAdmin;
    document.getElementById('store-view').classList.add('hidden');
    document.getElementById('history-view').classList.add('hidden');
    document.getElementById('admin-view').classList.add('hidden');

    if (isAdmin) {
        document.getElementById('admin-view').classList.remove('hidden');
        document.getElementById('view-text').innerText = 'Storefront';
        document.getElementById('view-icon').className = 'fa-solid fa-store';
        renderAdminOrders();
    } else {
        document.getElementById('store-view').classList.remove('hidden');
        document.getElementById('view-text').innerText = 'Admin Panel';
        document.getElementById('view-icon').className = 'fa-solid fa-lock';
    }
}

function renderAdminOrders() {
    const container = document.getElementById('admin-orders-container');
    const totalOrdersEl = document.getElementById('admin-total-orders');
    if (totalOrdersEl) totalOrdersEl.innerText = orders.length;
    if (!container) return;

    if (orders.length === 0) {
        container.innerHTML = `<div class="p-8 text-center text-slate-500 text-xs font-mono">No orders recorded yet.</div>`;
        return;
    }

    container.innerHTML = orders.map(ord => `
        <div class="p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div class="space-y-2">
                <div class="flex items-center gap-3">
                    <span class="font-bold font-mono text-sm text-white">${escapeHTML(ord.id)}</span>
                    <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20">${escapeHTML(ord.status)}</span>
                </div>
                <div class="text-xs text-slate-300 space-y-1">
                    <p><strong>Address:</strong> ${escapeHTML(ord.location)}</p>
                    <p><strong>Items:</strong> ${ord.items.map(i => `${i.quantity}x ${escapeHTML(i.name)}`).join(', ')}</p>
                </div>
            </div>
            <div class="flex items-center gap-3">
                <span class="text-base font-bold font-mono text-amber-400">$${Number(ord.total).toFixed(2)}</span>
                <button data-action="delete-order" data-order-id="${escapeHTML(ord.id)}" class="p-2 bg-rose-500/10 text-rose-400 rounded-lg"><i class="fa-solid fa-trash text-xs"></i></button>
            </div>
        </div>
    `).join('');
}

function renderHistoryOrders() {
    const container = document.getElementById('history-orders-container');
    if (!container) return;

    if (orders.length === 0) {
        container.innerHTML = `<div class="p-12 text-center text-slate-500 text-xs font-mono">No history available.</div>`;
        return;
    }

    container.innerHTML = orders.map(ord => `
        <div class="p-6 space-y-4">
            <div class="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span class="break-words font-bold text-white font-mono">${escapeHTML(ord.id)}</span>
                <span class="text-xs text-slate-500">${new Date(ord.date).toLocaleString()}</span>
            </div>
            <p class="text-xs text-amber-200">Location: ${escapeHTML(ord.location)}</p>
        </div>
    `).join('');
}

function deleteOrder(orderId) {
    const updatedOrders = orders.filter(o => o.id !== orderId);
    if (!saveStoredValue(ORDER_STORAGE_KEY, updatedOrders)) return;
    orders = updatedOrders;
    renderAdminOrders();
    renderHistoryOrders();
}

function clearAllOrders() {
    if (confirm("Clear all order history?")) {
        if (!saveStoredValue(ORDER_STORAGE_KEY, [])) return;
        orders = [];
        renderAdminOrders();
        renderHistoryOrders();
    }
}
