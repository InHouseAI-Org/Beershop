import React, { useState, useEffect } from 'react';
import api from '../../utils/api';
import { Lock, Unlock, Edit2, Check, X, TrendingUp, Search } from 'lucide-react';
import ProductMonthlyOrdersModal from './ProductMonthlyOrdersModal';

const InventoryTab = () => {
  const [inventory, setInventory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editQty, setEditQty] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [isLocked, setIsLocked] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      const [inventoryRes, productsRes] = await Promise.all([
        api.get('/inventory'),
        api.get('/products')
      ]);

      const inventoryData = inventoryRes.data;
      const productsData = productsRes.data;

      // Create a merged list: all products with their inventory data (if exists)
      const mergedInventory = productsData.map(product => {
        const inventoryItem = inventoryData.find(inv => inv.product_id === product.id);
        return {
          id: inventoryItem?.id || null, // inventory record ID (null if doesn't exist)
          product_id: product.id,
          product_name: product.product_name,
          qty: inventoryItem?.qty ?? null,
          alert_qty: parseFloat(product.alert_qty || 0),
          sale_price: product.sale_price,
          organisation_id: product.organisation_id
        };
      });

      setInventory(mergedInventory);
      setError('');
    } catch (err) {
      setError('Failed to fetch inventory data');
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const toggleTableLock = () => {
    setIsLocked(prev => {
      const newLocked = !prev;
      // If locking, cancel any active edit
      if (newLocked && editingId) {
        setEditingId(null);
        setEditQty('');
      }
      return newLocked;
    });
  };

  const handleEdit = (item) => {
    if (isLocked) {
      setError('Please unlock the table before editing');
      setTimeout(() => setError(''), 3000);
      return;
    }
    setError('');
    setEditingId(item.product_id); // Use product_id as the editing identifier
    setEditQty(item.qty !== null && item.qty !== undefined ? String(item.qty) : '');
  };

  const handleCancel = () => {
    setEditingId(null);
    setEditQty('');
  };

  const handleUpdate = async (item) => {
    if (isUpdating) return;

    const trimmed = String(editQty).trim();
    const parsedQty = Number(trimmed);
    if (trimmed === '' || !Number.isFinite(parsedQty) || parsedQty < 0) {
      setError('Please enter a valid non-negative quantity');
      return;
    }

    setIsUpdating(true);
    setError('');
    try {
      if (item.id) {
        // Update existing inventory record
        await api.put(`/inventory/${item.id}`, { qty: parsedQty });
      } else {
        // Create new inventory record for this product
        await api.post('/inventory', {
          productId: item.product_id,
          qty: parsedQty
        });
      }
      setEditingId(null);
      setEditQty('');
      await fetchData();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to update inventory');
      console.error(err);
    } finally {
      setIsUpdating(false);
    }
  };

  const handleViewOrders = (productId, productName) => {
    setSelectedProduct({ id: productId, name: productName });
    setModalOpen(true);
  };

  const handleCloseModal = () => {
    setModalOpen(false);
    setSelectedProduct(null);
  };

  // Calculate total inventory value
  const totalInventoryValue = inventory.reduce((sum, item) => {
    const qty = parseFloat(item.qty || 0);
    const salePrice = parseFloat(item.sale_price || 0);
    const itemValue = qty * salePrice;
    return sum + itemValue;
  }, 0);

  const filteredInventory = inventory.filter((item) =>
    item.product_name.toLowerCase().includes(searchTerm.trim().toLowerCase())
  );

  if (loading) {
    return <div>Loading...</div>;
  }

  return (
    <>
      {error && <div className="error" style={{ marginBottom: '1rem' }}>{error}</div>}

      <div className="mobile-stack" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <h2 style={{ color: '#000', margin: 0, fontSize: 'clamp(1.5rem, 5vw, 2rem)', fontWeight: '700', letterSpacing: '0.5px' }}>
          Inventory Management
        </h2>
        <button
          onClick={toggleTableLock}
          className="btn"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.75rem 1.25rem',
            background: isLocked ? '#000' : '#4CAF50',
            color: 'white',
            border: 'none',
            borderRadius: '8px',
            cursor: 'pointer',
            fontSize: '0.95rem',
            fontWeight: '600',
            transition: 'all 0.3s',
            boxShadow: '0 2px 8px rgba(0, 0, 0, 0.15)'
          }}
          title={isLocked ? 'Click to unlock table for editing' : 'Click to lock table'}
        >
          {isLocked ? (
            <>
              <Lock size={18} />
              Locked
            </>
          ) : (
            <>
              <Unlock size={18} />
              Unlocked
            </>
          )}
        </button>
      </div>

      {/* Total Inventory Value Summary */}
      <div style={{
        padding: 'clamp(1rem, 3vw, 1.5rem)',
        backgroundColor: '#e3f2fd',
        borderRadius: '12px',
        marginBottom: '1.5rem',
        border: '2px solid #2196F3',
        boxShadow: '0 4px 12px rgba(33, 150, 243, 0.15)'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 180px', minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: 'clamp(0.75rem, 2vw, 0.875rem)', color: '#1565c0', fontWeight: '600' }}>
              Total Inventory Value (at Sale Price)
            </p>
            <p style={{ margin: '0.5rem 0 0 0', fontSize: 'clamp(1.5rem, 4vw, 2rem)', fontWeight: '700', color: '#0d47a1' }}>
              ₹{totalInventoryValue.toFixed(2)}
            </p>
          </div>
          <div style={{
            padding: '0.875rem',
            backgroundColor: '#fff',
            borderRadius: '8px',
            textAlign: 'center',
            minWidth: '100px'
          }}>
            <p style={{ margin: 0, fontSize: '0.75rem', color: '#666', fontWeight: '600' }}>
              Total Items
            </p>
            <p style={{ margin: '0.25rem 0 0 0', fontSize: '1.5rem', fontWeight: '700', color: '#000' }}>
              {inventory.length}
            </p>
          </div>
        </div>
      </div>

      {/* Product Search */}
      <div style={{ position: 'relative', marginBottom: '1rem' }}>
        <Search size={18} style={{ position: 'absolute', left: '0.85rem', top: '50%', transform: 'translateY(-50%)', color: '#666', pointerEvents: 'none' }} />
        <input
          type="text"
          className="form-control"
          placeholder="Search inventory by product name..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          style={{ paddingLeft: '2.5rem' }}
        />
      </div>

      {/* Desktop Table View */}
      <div className="desktop-only">
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>Product Name</th>
                <th>Current Quantity</th>
                <th>Sale Price</th>
                <th>Inventory Value</th>
                <th>Actions</th>
                <th>Analytics</th>
              </tr>
            </thead>
            <tbody>
              {filteredInventory.length === 0 ? (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '2rem', color: '#666' }}>
                    No inventory data available
                  </td>
                </tr>
              ) : (
                filteredInventory.map(item => {
                  const qty = parseFloat(item.qty || 0);
                  const salePrice = parseFloat(item.sale_price || 0);
                  const itemValue = qty * salePrice;
                  const isLowStock = item.alert_qty > 0 && item.qty !== null && qty < item.alert_qty;

                  return (
                    <tr key={item.product_id}>
                      <td style={{ fontWeight: '600' }}>
                        {item.product_name}
                        {isLowStock && (
                          <span style={{
                            marginLeft: '0.5rem',
                            padding: '0.15rem 0.45rem',
                            fontSize: '0.72rem',
                            fontWeight: '700',
                            borderRadius: '999px',
                            backgroundColor: '#ffebee',
                            color: '#c62828'
                          }}>
                            Low (Alert &lt; {item.alert_qty})
                          </span>
                        )}
                      </td>
                      <td>
                        {editingId === item.product_id ? (
                          <input
                            type="number"
                            min="0"
                            step="1"
                            className="form-control"
                            value={editQty}
                            onChange={(e) => setEditQty(e.target.value)}
                            style={{ width: '150px', display: 'inline-block' }}
                          />
                        ) : (
                          <span style={{ fontSize: '1.25rem', fontWeight: '700', color: item.qty === null ? '#999' : '#000' }}>
                            {item.qty === null ? 'Not Set' : item.qty}
                          </span>
                        )}
                      </td>
                      <td style={{ fontSize: '1rem', fontWeight: '600', color: '#666' }}>
                        ₹{salePrice.toFixed(2)}
                      </td>
                      <td style={{ fontSize: '1.125rem', fontWeight: '700', color: '#2196F3' }}>
                        ₹{itemValue.toFixed(2)}
                      </td>
                      <td>
                        {editingId === item.product_id ? (
                          <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <button
                              onClick={() => handleUpdate(item)}
                              disabled={isUpdating}
                              className="btn btn-primary"
                              style={{ padding: '0.5rem 1rem', fontSize: '0.875rem', opacity: isUpdating ? 0.6 : 1 }}
                            >
                              {isUpdating ? 'Saving...' : 'Save'}
                            </button>
                            <button
                              onClick={handleCancel}
                              className="btn btn-secondary"
                              style={{ padding: '0.5rem 1rem', fontSize: '0.875rem' }}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => handleEdit(item)}
                            className="btn btn-primary"
                            style={{
                              padding: '0.5rem 1rem',
                              fontSize: '0.875rem',
                              opacity: isLocked ? 0.5 : 1,
                              cursor: isLocked ? 'not-allowed' : 'pointer'
                            }}
                            disabled={isLocked}
                          >
                            Edit Quantity
                          </button>
                        )}
                      </td>
                      <td>
                        <button
                          onClick={() => handleViewOrders(item.product_id, item.product_name)}
                          className="btn"
                          style={{
                            padding: '0.5rem 1rem',
                            fontSize: '0.875rem',
                            backgroundColor: '#4CAF50',
                            color: 'white',
                            border: 'none',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.5rem'
                          }}
                        >
                          <TrendingUp size={16} />
                          View Orders
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Card View */}
      <div className="mobile-only">
        {filteredInventory.length === 0 ? (
          <div className="card" style={{ textAlign: 'center', padding: '2rem', color: '#666' }}>
            No inventory data available
          </div>
        ) : (
          filteredInventory.map(item => {
            const qty = parseFloat(item.qty || 0);
            const salePrice = parseFloat(item.sale_price || 0);
            const itemValue = qty * salePrice;
            const isLowStock = item.alert_qty > 0 && item.qty !== null && qty < item.alert_qty;

            return (
              <div key={item.product_id} className="card" style={{ marginBottom: '1rem', padding: '1.25rem' }}>
                <div style={{ marginBottom: '1rem' }}>
                  <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '1.125rem', fontWeight: '700', color: '#000' }}>
                    {item.product_name}
                    {isLowStock && (
                      <span style={{
                        marginLeft: '0.5rem',
                        padding: '0.15rem 0.45rem',
                        fontSize: '0.72rem',
                        fontWeight: '700',
                        borderRadius: '999px',
                        backgroundColor: '#ffebee',
                        color: '#c62828'
                      }}>
                        Low
                      </span>
                    )}
                  </h3>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0', borderBottom: '1px solid #f0f0f0' }}>
                    <span style={{ fontSize: '0.875rem', color: '#666', fontWeight: '600' }}>Sale Price</span>
                    <span style={{ fontSize: '1rem', fontWeight: '600', color: '#666' }}>₹{salePrice.toFixed(2)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0', borderBottom: '1px solid #f0f0f0' }}>
                    <span style={{ fontSize: '0.875rem', color: '#666', fontWeight: '600' }}>Current Quantity</span>
                    {editingId === item.product_id ? (
                      <input
                        type="number"
                        min="0"
                        step="1"
                        className="form-control"
                        value={editQty}
                        onChange={(e) => setEditQty(e.target.value)}
                        style={{ width: '120px', padding: '0.5rem', fontSize: '1rem' }}
                        autoFocus
                      />
                    ) : (
                      <span style={{ fontSize: '1.25rem', fontWeight: '700', color: item.qty === null ? '#999' : '#000' }}>
                        {item.qty === null ? 'Not Set' : item.qty}
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0' }}>
                    <span style={{ fontSize: '0.875rem', color: '#666', fontWeight: '600' }}>Inventory Value</span>
                    <span style={{ fontSize: '1.125rem', fontWeight: '700', color: '#2196F3' }}>₹{itemValue.toFixed(2)}</span>
                  </div>
                </div>

                {editingId === item.product_id ? (
                  <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                    <button
                      onClick={() => handleUpdate(item)}
                      disabled={isUpdating}
                      className="btn btn-primary"
                      style={{ flex: 1, opacity: isUpdating ? 0.6 : 1 }}
                    >
                      <Check size={16} style={{ marginRight: '0.5rem' }} />
                      {isUpdating ? 'Saving...' : 'Save'}
                    </button>
                    <button
                      onClick={handleCancel}
                      className="btn btn-secondary"
                      style={{ flex: 1 }}
                    >
                      <X size={16} style={{ marginRight: '0.5rem' }} />
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => handleEdit(item)}
                    className="btn btn-primary"
                    style={{
                      width: '100%',
                      opacity: isLocked ? 0.5 : 1,
                      cursor: isLocked ? 'not-allowed' : 'pointer',
                      marginBottom: '0.5rem'
                    }}
                    disabled={isLocked}
                  >
                    <Edit2 size={16} style={{ marginRight: '0.5rem' }} />
                    Edit Quantity
                  </button>
                )}

                <button
                  onClick={() => handleViewOrders(item.product_id, item.product_name)}
                  className="btn"
                  style={{
                    width: '100%',
                    backgroundColor: '#4CAF50',
                    color: 'white',
                    border: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.5rem'
                  }}
                >
                  <TrendingUp size={16} />
                  View Monthly Orders
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Modal */}
      {modalOpen && selectedProduct && (
        <ProductMonthlyOrdersModal
          productId={selectedProduct.id}
          productName={selectedProduct.name}
          onClose={handleCloseModal}
        />
      )}

      <style>{`
        @media (min-width: 768px) {
          .desktop-only {
            display: block !important;
          }
          .mobile-only {
            display: none !important;
          }
        }
        @media (max-width: 767px) {
          .desktop-only {
            display: none !important;
          }
          .mobile-only {
            display: block !important;
          }
        }
      `}</style>
    </>
  );
};

export default InventoryTab;
