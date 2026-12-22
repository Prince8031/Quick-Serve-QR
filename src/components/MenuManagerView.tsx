import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  Utensils,
  XCircle,
} from 'lucide-react';
import type {
  Category,
  DriveImageFile,
  InventoryItem,
  MenuItem,
  RestaurantSettings,
  UserRole,
} from '../types';
import { callBackend } from '../lib/apiClient';
import {
  canRolePerformAction,
  formatCurrency,
  isSafeImageUrl,
  resolveCurrencySymbol,
} from '../lib/domainRules';
import { ConfirmDialog } from './ConfirmDialog';
import {
  AlertBanner,
  Button,
  Card,
  EmptyState,
  FormField,
  Input,
  ModalDialog,
  PageHeader,
  SafeImage,
  SegmentedTabs,
  Select,
  StatusBadge,
} from './ui';

interface MenuManagerViewProps {
  userRole: UserRole;
  settings: RestaurantSettings;
}

export function MenuManagerView({ userRole, settings }: MenuManagerViewProps) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [selectedCat, setSelectedCat] = useState<string>('ALL');
  const [availabilityFilter, setAvailabilityFilter] = useState<'ALL' | 'AVAILABLE' | 'PAUSED'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Category form
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [savingCat, setSavingCat] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatDesc, setEditCatDesc] = useState('');
  const [editCatActive, setEditCatActive] = useState(true);
  const [savingCatEdit, setSavingCatEdit] = useState(false);

  // Menu Item modal form (create or edit)
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string>('');
  const [itemName, setItemName] = useState('');
  const [itemCatId, setItemCatId] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemPrep, setItemPrep] = useState('12');
  const [itemTag, setItemTag] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [itemInvId, setItemInvId] = useState('');
  const [itemInvUsage, setItemInvUsage] = useState('1');
  const [itemImageUrl, setItemImageUrl] = useState('');
  const [itemDriveFileId, setItemDriveFileId] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [savingItem, setSavingItem] = useState(false);

  // Confirmation modal state
  const [pendingDeleteItem, setPendingDeleteItem] = useState<MenuItem | null>(null);
  const [pendingDeleteCat, setPendingDeleteCat] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canManage = canRolePerformAction(userRole, ['OWNER', 'MANAGER']);
  const canToggleAvail = canRolePerformAction(userRole, ['OWNER', 'MANAGER', 'KITCHEN']);
  const sym = resolveCurrencySymbol(settings.currencySymbol);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [cats, menu] = await Promise.all([
        callBackend<Category[]>('categories.list'),
        callBackend<MenuItem[]>('menu.list'),
      ]);
      setCategories(cats);
      setItems(menu);
      if (!itemCatId && cats.length > 0) setItemCatId(cats[0].id);

      if (canManage) {
        try {
          const inv = await callBackend<InventoryItem[]>('inventory.list');
          setInventory(inv);
        } catch {
          // Optional if role lacks inventory read
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load menu.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (catName.trim().length < 2) {
      setError('Category name must be at least 2 characters.');
      return;
    }
    const normalizedCat = catName.trim().toLowerCase();
    if (categories.some((c) => c.name.trim().toLowerCase() === normalizedCat)) {
      setError(`Category "${catName.trim()}" already exists.`);
      return;
    }
    setSavingCat(true);
    try {
      const created = await callBackend<Category>('categories.create', {
        name: catName.trim(),
        description: catDesc.trim(),
        sortOrder: categories.length + 1,
      });
      setCategories((prev) => [...prev, created]);
      setItemCatId(created.id);
      setCatName('');
      setCatDesc('');
      setSuccess(`Category "${created.name}" created.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create category.');
    } finally {
      setSavingCat(false);
    }
  }

  function openEditCategory(cat: Category) {
    setError('');
    setSuccess('');
    setEditingCat(cat);
    setEditCatName(cat.name);
    setEditCatDesc(cat.description || '');
    setEditCatActive(cat.isActive);
  }

  async function handleSaveEditCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!editingCat) return;
    setError('');
    setSuccess('');
    const trimmed = editCatName.trim();
    if (trimmed.length < 2) {
      setError('Category name must be at least 2 characters.');
      return;
    }
    if (
      categories.some(
        (c) => c.id !== editingCat.id && c.name.trim().toLowerCase() === trimmed.toLowerCase()
      )
    ) {
      setError(`Category "${trimmed}" already exists.`);
      return;
    }
    setSavingCatEdit(true);
    try {
      const updated = await callBackend<Category>('categories.update', {
        id: editingCat.id,
        name: trimmed,
        description: editCatDesc.trim(),
        isActive: editCatActive,
      });
      setCategories((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setEditingCat(null);
      setSuccess(`Updated category "${updated.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update category.');
    } finally {
      setSavingCatEdit(false);
    }
  }

  async function handleConfirmDeleteCategory() {
    if (!pendingDeleteCat) return;
    setError('');
    setSuccess('');
    setDeleting(true);
    try {
      await callBackend('categories.delete', { id: pendingDeleteCat.id });
      setCategories((prev) => prev.filter((c) => c.id !== pendingDeleteCat.id));
      if (selectedCat === pendingDeleteCat.id) setSelectedCat('ALL');
      setSuccess(`Deleted category "${pendingDeleteCat.name}".`);
      setPendingDeleteCat(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete category.');
    } finally {
      setDeleting(false);
    }
  }

  function resetItemForm() {
    setEditingItemId('');
    setItemName('');
    setItemPrice('');
    setItemPrep('12');
    setItemDesc('');
    setItemTag('');
    setItemInvId('');
    setItemInvUsage('1');
    setItemImageUrl('');
    setItemDriveFileId('');
    if (categories.length > 0) setItemCatId(categories[0].id);
  }

  function openCreateModal() {
    setError('');
    setSuccess('');
    resetItemForm();
    setShowItemModal(true);
  }

  function startEditItem(item: MenuItem) {
    setError('');
    setSuccess('');
    setEditingItemId(item.id);
    setItemName(item.name);
    setItemCatId(item.categoryId);
    setItemPrice(String(item.price));
    setItemPrep(String(item.prepTimeMinutes || 12));
    setItemTag(item.dietaryTag || '');
    setItemDesc(item.description || '');
    setItemInvId(item.inventoryItemId || '');
    setItemInvUsage(String(item.inventoryUsagePerUnit || 1));
    setItemImageUrl(item.imageUrl || '');
    setItemDriveFileId(item.driveFileId || '');
    setShowItemModal(true);
  }

  async function handleImageFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSuccess('');

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please choose a JPEG, PNG, or WebP image.');
      e.target.value = '';
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setError('Image exceeds the 3 MB Google Drive upload limit.');
      e.target.value = '';
      return;
    }

    setUploadingImage(true);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read selected file.'));
        reader.readAsDataURL(file);
      });
      const uploaded = await callBackend<DriveImageFile>('drive.uploadImage', {
        fileName: file.name,
        mimeType: file.type,
        base64Data,
      });
      setItemImageUrl(uploaded.viewUrl);
      setItemDriveFileId(uploaded.fileId);
      setSuccess(`Uploaded "${uploaded.fileName}" (${Math.round(uploaded.sizeBytes / 1024)} KB).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Drive upload failed.');
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  }

  async function handleSaveMenuItem(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    const parsedPrice = Number(itemPrice);
    if (itemName.trim().length < 2) {
      setError('Menu item name must be at least 2 characters.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setError('Please enter a valid positive price.');
      return;
    }
    if (!itemCatId) {
      setError('Please create and select a category first.');
      return;
    }

    setSavingItem(true);
    try {
      const safePrep = Math.max(1, Math.min(240, Math.round(Number(itemPrep) || 12)));
      const safeInvUsage = itemInvId ? Math.max(0, Number(itemInvUsage) || 1) : 0;
      const payload = {
        categoryId: itemCatId,
        name: itemName.trim(),
        description: itemDesc.trim(),
        price: parsedPrice,
        prepTimeMinutes: safePrep,
        dietaryTag: itemTag.trim(),
        imageUrl: itemImageUrl,
        driveFileId: itemDriveFileId,
        inventoryItemId: itemInvId,
        inventoryUsagePerUnit: safeInvUsage,
      };
      if (editingItemId) {
        const updated = await callBackend<MenuItem>('menu.update', {
          id: editingItemId,
          ...payload,
        });
        setItems((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        resetItemForm();
        setShowItemModal(false);
        setSuccess(`Updated menu item "${updated.name}".`);
      } else {
        const created = await callBackend<MenuItem>('menu.create', {
          ...payload,
          isAvailable: true,
        });
        setItems((prev) => [created, ...prev]);
        resetItemForm();
        setShowItemModal(false);
        setSuccess(`Menu item "${created.name}" added.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save menu item.');
    } finally {
      setSavingItem(false);
    }
  }

  async function handleToggleAvailability(item: MenuItem) {
    setError('');
    try {
      const updated = await callBackend<MenuItem>('menu.update', {
        id: item.id,
        isAvailable: !item.isAvailable,
      });
      setItems((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update availability.');
    }
  }

  async function handleConfirmDeleteItem() {
    if (!pendingDeleteItem) return;
    setError('');
    setDeleting(true);
    try {
      await callBackend('menu.delete', { id: pendingDeleteItem.id });
      setItems((prev) => prev.filter((m) => m.id !== pendingDeleteItem.id));
      if (editingItemId === pendingDeleteItem.id) {
        resetItemForm();
        setShowItemModal(false);
      }
      setSuccess(`Deleted "${pendingDeleteItem.name}".`);
      setPendingDeleteItem(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete menu item.');
    } finally {
      setDeleting(false);
    }
  }

  const categoryNameById = useMemo(
    () => Object.fromEntries(categories.map((c) => [c.id, c.name])),
    [categories]
  );

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((m) => {
      if (selectedCat !== 'ALL' && m.categoryId !== selectedCat) return false;
      if (availabilityFilter === 'AVAILABLE' && !m.isAvailable) return false;
      if (availabilityFilter === 'PAUSED' && m.isAvailable) return false;
      if (q) {
        const hay = `${m.name} ${m.description} ${m.dietaryTag} ${categoryNameById[m.categoryId] || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, selectedCat, availabilityFilter, searchQuery, categoryNameById]);

  const availableCount = items.filter((i) => i.isAvailable).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Menu Management"
        subtitle={`${items.length} dishes across ${categories.length} categories · ${availableCount} currently available for QR ordering`}
        actions={
          canManage && (
            <Button variant="primary" size="md" leftIcon={<Plus className="w-4 h-4" />} onClick={openCreateModal}>
              Add Menu Item
            </Button>
          )
        }
      />

      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner tone="success" message={success} onDismiss={() => setSuccess('')} />}

      {/* Search & Availability Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            type="search"
            aria-label="Search menu items"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search dishes, ingredients, or dietary labels..."
            className="pl-10"
          />
        </div>
        <SegmentedTabs
          ariaLabel="Availability filter"
          value={availabilityFilter}
          onChange={setAvailabilityFilter}
          options={[
            { id: 'ALL', label: 'All', count: items.length },
            { id: 'AVAILABLE', label: 'Available', count: availableCount },
            { id: 'PAUSED', label: 'Sold Out', count: items.length - availableCount },
          ]}
        />
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Left: Categories Directory */}
        <Card className="lg:col-span-4 xl:col-span-3 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-navy-900">Categories</h2>
            <span className="font-mono tabular-nums text-xs text-slate-500">{categories.length}</span>
          </div>

          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setSelectedCat('ALL')}
              className={`w-full flex items-center justify-between px-3 py-2 text-sm rounded-lg transition-colors cursor-pointer ${
                selectedCat === 'ALL'
                  ? 'bg-navy-900 text-white font-semibold'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span>All Menu Items</span>
              <span className="font-mono tabular-nums text-xs opacity-80">{items.length}</span>
            </button>
            {categories.map((cat) => {
              const count = items.filter((m) => m.categoryId === cat.id).length;
              const selected = selectedCat === cat.id;
              return (
                <div
                  key={cat.id}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm transition-colors ${
                    selected
                      ? 'bg-navy-900 text-white font-semibold'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedCat(cat.id)}
                    className="flex-1 text-left truncate cursor-pointer"
                  >
                    {cat.name}
                  </button>
                  <span className="font-mono tabular-nums text-xs opacity-80">{count}</span>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => openEditCategory(cat)}
                      aria-label={`Edit category ${cat.name}`}
                      className="min-w-[32px] min-h-[32px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1 opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {canManage && count === 0 && (
                    <button
                      type="button"
                      onClick={() => setPendingDeleteCat(cat)}
                      aria-label={`Delete category ${cat.name}`}
                      className="min-w-[32px] min-h-[32px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1 opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {canManage && (
            <form onSubmit={handleCreateCategory} className="pt-4 border-t border-slate-200 space-y-2.5">
              <div className="text-xs font-semibold text-navy-900">New Category</div>
              <Input
                id="new-cat-name"
                type="text"
                aria-label="Category name"
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="e.g. Tandoor & Kebabs"
              />
              <Input
                type="text"
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                placeholder="Short description (optional)"
                aria-label="Category description"
              />
              <Button type="submit" variant="secondary" size="sm" loading={savingCat} className="w-full">
                Create Category
              </Button>
            </form>
          )}
        </Card>

        {/* Right: Dish Cards Grid */}
        <section className="lg:col-span-8 xl:col-span-9">
          {loading ? (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : visibleItems.length === 0 ? (
            <EmptyState
              icon={<Utensils className="w-5 h-5" />}
              title="No matching dishes"
              description={
                searchQuery
                  ? `No dishes matched "${searchQuery}". Try clearing your search or category filter.`
                  : 'Add your first menu item with authoritative INR pricing and photography.'
              }
              action={
                canManage && !searchQuery ? (
                  <Button variant="primary" size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={openCreateModal}>
                    Add Menu Item
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5">
              {visibleItems.map((item) => (
                <article
                  key={item.id}
                  className={`bg-white border border-slate-200/90 rounded-xl overflow-hidden flex flex-col justify-between transition-shadow hover:shadow-md ${
                    !item.isAvailable ? 'opacity-80' : ''
                  }`}
                >
                  <div>
                    <div className="aspect-4/3 bg-slate-100 overflow-hidden relative">
                      <SafeImage
                        src={item.imageUrl}
                        alt={item.name}
                        fallbackTitle={item.name}
                        fallbackSubtitle={categoryNameById[item.categoryId] || 'Menu'}
                        className="w-full h-full object-cover"
                      />
                    </div>

                    <div className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-display font-bold text-base text-navy-900 leading-snug">
                          {item.name}
                        </h3>
                        <span className="font-mono tabular-nums font-bold text-sm text-teal-800 whitespace-nowrap">
                          {formatCurrency(item.price, sym)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                        <span>{categoryNameById[item.categoryId] || 'Menu'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Clock className="w-3 h-3" />
                          {item.prepTimeMinutes}m
                        </span>
                        {item.dietaryTag && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-slate-700">{item.dietaryTag}</span>
                          </>
                        )}
                      </div>

                      {item.description && (
                        <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                          {item.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between gap-2 bg-slate-50/50">
                    {canToggleAvail ? (
                      <button
                        type="button"
                        onClick={() => handleToggleAvailability(item)}
                        className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded-md"
                      >
                        <StatusBadge
                          tone={item.isAvailable ? 'emerald' : 'rose'}
                          label={item.isAvailable ? 'Available' : 'Sold Out'}
                          icon={
                            item.isAvailable ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <XCircle className="w-3 h-3" />
                            )
                          }
                        />
                      </button>
                    ) : (
                      <StatusBadge
                        tone={item.isAvailable ? 'emerald' : 'rose'}
                        label={item.isAvailable ? 'Available' : 'Sold Out'}
                      />
                    )}

                    {canManage && (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEditItem(item)}
                          aria-label={`Edit menu item ${item.name}`}
                          className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-2 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteItem(item)}
                          aria-label={`Delete menu item ${item.name}`}
                          className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-2 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Add / Edit Menu Item Dialog */}
      <ModalDialog
        open={showItemModal && canManage}
        title={editingItemId ? 'Edit Menu Item' : 'Add Menu Item'}
        subtitle="Authoritative dish pricing saved to MenuItems sheet; photos stored in Google Drive"
        onClose={() => {
          resetItemForm();
          setShowItemModal(false);
        }}
      >
        <form onSubmit={handleSaveMenuItem} noValidate className="space-y-5">
          <div className="grid sm:grid-cols-2 gap-4">
            <FormField id="mi-name" label="Dish Name" required>
              <Input
                id="mi-name"
                type="text"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder="Paneer Tikka Masala"
              />
            </FormField>

            <FormField id="mi-cat" label="Category" required>
              <Select id="mi-cat" value={itemCatId} onChange={(e) => setItemCatId(e.target.value)}>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <FormField id="mi-price" label={`Price (${sym})`} required>
              <Input
                id="mi-price"
                type="number"
                step="0.01"
                min="0.01"
                value={itemPrice}
                onChange={(e) => setItemPrice(e.target.value)}
                placeholder="295.00"
                className="font-mono"
              />
            </FormField>

            <FormField id="mi-prep" label="Prep Time (min)">
              <Input
                id="mi-prep"
                type="number"
                min="1"
                value={itemPrep}
                onChange={(e) => setItemPrep(e.target.value)}
                className="font-mono"
              />
            </FormField>

            <FormField id="mi-tag" label="Dietary Label">
              <Input
                id="mi-tag"
                type="text"
                value={itemTag}
                onChange={(e) => setItemTag(e.target.value)}
                placeholder="Vegetarian, Spicy"
              />
            </FormField>
          </div>

          <FormField id="mi-desc" label="Description">
            <Input
              id="mi-desc"
              type="text"
              value={itemDesc}
              onChange={(e) => setItemDesc(e.target.value)}
              placeholder="Char-grilled cottage cheese simmered in spiced tomato-cashew gravy"
            />
          </FormField>

          <div className="grid sm:grid-cols-2 gap-4">
            <FormField id="mi-inv" label="Link Inventory SKU" hint="Auto-deduct on order">
              <Select id="mi-inv" value={itemInvId} onChange={(e) => setItemInvId(e.target.value)}>
                <option value="">None</option>
                {inventory.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.name} ({inv.currentStock} {inv.unit})
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField id="mi-usage" label="Stock Units Per Dish">
              <Input
                id="mi-usage"
                type="number"
                step="0.1"
                min="0"
                disabled={!itemInvId}
                value={itemInvUsage}
                onChange={(e) => setItemInvUsage(e.target.value)}
                className="font-mono"
              />
            </FormField>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-slate-200">
            <div className="text-xs font-semibold text-slate-700">Dish Photo (Google Drive)</div>
            <div className="flex flex-wrap items-center gap-4">
              {itemImageUrl && isSafeImageUrl(itemImageUrl) && (
                <img
                  src={itemImageUrl}
                  alt="Dish preview"
                  referrerPolicy="no-referrer"
                  className="w-24 h-18 object-cover rounded-lg border border-slate-200 shrink-0"
                />
              )}
              <label className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-navy-900 bg-slate-50 border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer transition-colors">
                <Upload className="w-4 h-4 text-teal-700" />
                <span>
                  {uploadingImage
                    ? 'Uploading to Drive...'
                    : itemImageUrl
                    ? 'Replace Dish Photo'
                    : 'Upload JPEG / PNG / WebP'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleImageFileSelected}
                  className="sr-only"
                />
              </label>
              {itemDriveFileId && (
                <span className="text-[11px] font-mono text-slate-500 break-all">
                  Drive ID: {itemDriveFileId}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-4 border-t border-slate-200">
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                resetItemForm();
                setShowItemModal(false);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              loading={savingItem || uploadingImage}
            >
              {editingItemId ? 'Update Menu Item' : 'Save Menu Item'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(pendingDeleteItem)}
        title="Delete Menu Item?"
        description={
          pendingDeleteItem
            ? `Permanently remove "${pendingDeleteItem.name}" from your MenuItems sheet? Customers will no longer see it on the QR menu.`
            : ''
        }
        confirmLabel="Delete Item"
        busy={deleting}
        onConfirm={handleConfirmDeleteItem}
        onCancel={() => setPendingDeleteItem(null)}
      />

      <ModalDialog
        open={Boolean(editingCat)}
        onClose={() => setEditingCat(null)}
        title="Edit Category"
        subtitle="Update category details or visibility in the Categories sheet"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveEditCategory} className="space-y-4">
          <FormField id="edit-cat-name" label="Category Name" required>
            <Input
              id="edit-cat-name"
              type="text"
              value={editCatName}
              onChange={(e) => setEditCatName(e.target.value)}
              required
            />
          </FormField>
          <FormField id="edit-cat-desc" label="Description">
            <Input
              id="edit-cat-desc"
              type="text"
              value={editCatDesc}
              onChange={(e) => setEditCatDesc(e.target.value)}
              placeholder="Short description (optional)"
            />
          </FormField>
          <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={editCatActive}
              onChange={(e) => setEditCatActive(e.target.checked)}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>Active on customer QR menu</span>
          </label>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setEditingCat(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={savingCatEdit}>
              Save Category
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(pendingDeleteCat)}
        title="Delete Category?"
        description={
          pendingDeleteCat
            ? `Remove the empty category "${pendingDeleteCat.name}" from your Categories sheet?`
            : ''
        }
        confirmLabel="Delete Category"
        busy={deleting}
        onConfirm={handleConfirmDeleteCategory}
        onCancel={() => setPendingDeleteCat(null)}
      />
    </div>
  );
}
