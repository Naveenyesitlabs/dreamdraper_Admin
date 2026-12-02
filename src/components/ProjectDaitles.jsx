import { useEffect, useMemo, useRef, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { toast } from 'react-toastify'
import { getAllUsersProject } from '../redux/admin/slices/projectManagemetSlice'
import { fetchAllSubscribers, getProjectAssetDetails } from '../redux/admin/Api'
import MyPicker from './commanComponents/MyPicker'
import Pagination from './commanComponents/Pagination'
import SearchBox from './table/SearchBox'
import { isActiveProject } from '../utils/projectStatus'

const isAzureObjectName = (value) => typeof value === 'string' && value.startsWith('users/');

const needsProfileImageResolution = (value) => {
    if (typeof value !== 'string' || !value.trim()) return false;
    const image = value.trim();
    return isAzureObjectName(image) || /\/profileImage\/Image\/users\//i.test(image);
};

const getLegacyBlueprintUrl = (value) => {
    if (typeof value !== 'string' || !value.trim()) return null;
    const blueprint = value.trim();
    if (/^(https?:|data:image\/|blob:)/i.test(blueprint)) return blueprint;
    if (isAzureObjectName(blueprint)) return null;

    const base = String(import.meta.env.VITE_LOCAL_BACKEND_URL || '').replace(/\/+$/, '');
    return base ? `${base}/${blueprint.replace(/^\/+/, '')}` : blueprint;
};

const getActivePlanName = (subscription) => {
    const plan = subscription?.Plan;
    if (!plan || Number(plan.is_storeage) === 1) return 'Free';

    const status = String(
        subscription.manual_suscribe ||
        subscription.Transactions?.[0]?.status ||
        subscription.status ||
        subscription.payment_status ||
        ''
    ).trim().toLowerCase();
    if (!['paid', 'active', 'trialing', 'succeeded', 'complete', 'completed'].includes(status)) {
        return 'Free';
    }

    const endDate = subscription.end_date ? new Date(subscription.end_date).getTime() : NaN;
    if (Number.isFinite(endDate) && endDate < Date.now()) return 'Free';

    const price = Number(String(plan.price ?? '').replace(/[^\d.-]/g, ''));
    const planName = String(plan.plan_name || 'Paid plan').replace(/^DreamDraper\s+/i, '').trim();
    return Number.isFinite(price) && price > 0 ? (planName || 'Paid plan') : 'Free';
};

const loadImage = (src) => new Promise((resolve, reject) => {
    const image = new Image();
    if (/^https?:\/\//i.test(src) && new URL(src).origin !== window.location.origin) {
        image.crossOrigin = 'anonymous';
    }
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The project image could not be loaded for JPG export.'));
    image.src = src;
});

const make4KJpeg = async (source, projectName) => {
    const image = await loadImage(source);
    const originalWidth = image.naturalWidth || image.width;
    const originalHeight = image.naturalHeight || image.height;
    if (!originalWidth || !originalHeight) throw new Error('The project image has no usable dimensions.');

    const scale = 3840 / Math.max(originalWidth, originalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(originalWidth * scale));
    canvas.height = Math.max(1, Math.round(originalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The browser could not prepare the JPG export.');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    const jpeg = await new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => blob ? resolve(blob) : reject(new Error('The browser could not create the JPG export.')),
            'image/jpeg',
            1
        );
    });
    const objectUrl = URL.createObjectURL(jpeg);
    const link = document.createElement('a');
    const safeName = String(projectName || 'project').replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim() || 'project';
    link.href = objectUrl;
    link.download = `${safeName}-DD.jpg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
};

const ProjectDaitles = ({ user, onBack }) => {
    const [dateRange, setDateRange] = useState({ startDate: null, endDate: null });
    const hasFetched = useRef(false);
    const dispatch = useDispatch()
    const { allProjectWithUser } = useSelector((state) => state.project);
    const [projectData, setProjectData] = useState([]);
    const [userDaitles, setUserDaitles] = useState([])
    const [loading, setLoading] = useState(true);
    const [searchText, setSearchText] = useState("");
    const [filteredData, setFilteredData] = useState([])
    const [currentPage, setCurrentPage] = useState(1);
    const [resolvedProjectImages, setResolvedProjectImages] = useState({});
    const [resolvedProfileImage, setResolvedProfileImage] = useState(null);
    const [subscription, setSubscription] = useState(null);
    const [subscriptionLoading, setSubscriptionLoading] = useState(true);
    const [downloadingProjectId, setDownloadingProjectId] = useState(null);
    const [isProfilePreviewOpen, setIsProfilePreviewOpen] = useState(false);
    const attemptedProjectResolutions = useRef(new Set());
    const attemptedProfileResolution = useRef(false);
    const itemsPerPage = 9;

    useEffect(() => {
        if (user.id) {
            if (hasFetched.current) return;
            hasFetched.current = true;
            setLoading(true)
            dispatch(getAllUsersProject({ id: user.id }))
        }
    }, [])

    useEffect(() => {
        if (allProjectWithUser) {
            const projects = Array.isArray(allProjectWithUser.projects) ? allProjectWithUser.projects : [];
            setProjectData(projects.filter(isActiveProject));
            setUserDaitles(allProjectWithUser.user || {});
            setLoading(false);
        }
    }, [allProjectWithUser]);

    useEffect(() => {
        let cancelled = false;
        setSubscriptionLoading(true);
        fetchAllSubscribers()
            .then((response) => {
                const subscribers = Array.isArray(response.data?.data) ? response.data.data : [];
                const userSubscription = subscribers.find((item) =>
                    String(item?.User?.id) === String(user?.id)
                );
                if (!cancelled) setSubscription(userSubscription || null);
            })
            .catch(() => {
                if (!cancelled) setSubscription(null);
            })
            .finally(() => {
                if (!cancelled) setSubscriptionLoading(false);
            });

        return () => { cancelled = true; };
    }, [user?.id]);

    useEffect(() => {
        const list = Array.isArray(projectData) ? projectData : [];
        let filtered = [...list];
        if (searchText) {
            const term = searchText.toLowerCase();
            filtered = filtered.filter((item) => {
                const searchableValues = [
                    item?.projectName,
                    item?.uuid,
                    item?.id,
                    item?.createdAt,
                    item?.updatedAt,
                    item?.createdAt ? new Date(item.createdAt).toLocaleDateString() : '',
                    item?.updatedAt ? new Date(item.updatedAt).toLocaleDateString() : '',
                ];
                return searchableValues.some((value) =>
                    String(value ?? '').toLowerCase().includes(term)
                );
            });
        }
        if (dateRange.startDate && dateRange.endDate) {
            const start = new Date(dateRange.startDate).setHours(0, 0, 0, 0);
            const end = new Date(dateRange.endDate).setHours(23, 59, 59, 999);
            filtered = filtered.filter(item => {
                const itemDate = new Date(item.createdAt).getTime();
                return itemDate >= start && itemDate <= end;
            });
        }
        setFilteredData(filtered);
        setCurrentPage(1)
    }, [projectData, searchText, dateRange]);

    const totalItems = filteredData?.length;
    const startIndex = (currentPage - 1) * itemsPerPage;
    const currentItems = useMemo(
        () => filteredData.slice(startIndex, startIndex + itemsPerPage),
        [filteredData, startIndex, itemsPerPage]
    );

    useEffect(() => {
        const visibleProjects = currentItems;
        const resolveProfile = needsProfileImageResolution(userDaitles?.profileImage) &&
            !resolvedProfileImage && !attemptedProfileResolution.current;
        const projectsToResolve = visibleProjects.filter((project) =>
            (isAzureObjectName(project?.blueprint) || (resolveProfile && project.id === visibleProjects[0]?.id)) &&
            !attemptedProjectResolutions.current.has(project.id) &&
            !Object.prototype.hasOwnProperty.call(resolvedProjectImages, project.id)
        );

        if (projectsToResolve.length === 0) return;
        if (resolveProfile) attemptedProfileResolution.current = true;
        projectsToResolve.forEach((project) => attemptedProjectResolutions.current.add(project.id));

        let cancelled = false;
        let settled = false;
        Promise.all(projectsToResolve.map(async (project) => {
            try {
                const response = await getProjectAssetDetails({ id: project.id });
                return { id: project.id, data: response.data?.data };
            } catch {
                return { id: project.id, data: null };
            }
        })).then((results) => {
            settled = true;
            if (cancelled) return;

            const imageUpdates = {};
            let profileImage = null;
            results.forEach(({ id, data }) => {
                imageUpdates[id] = data?.projectData?.blueprint || null;
                if (!profileImage && data?.userData?.profileImage) {
                    profileImage = data.userData.profileImage;
                }
            });
            setResolvedProjectImages((current) => ({ ...current, ...imageUpdates }));
            if (profileImage) setResolvedProfileImage(profileImage);
        });

        return () => {
            cancelled = true;
            if (!settled) {
                projectsToResolve.forEach((project) => attemptedProjectResolutions.current.delete(project.id));
                if (resolveProfile) attemptedProfileResolution.current = false;
            }
        };
    }, [currentItems, userDaitles?.profileImage, resolvedProjectImages, resolvedProfileImage]);

    const profileImageSrc = resolvedProfileImage ||
        (needsProfileImageResolution(userDaitles?.profileImage)
            ? './images/images/no-profile-picture.svg'
            : userDaitles?.profileImage || './images/images/no-profile-picture.svg');

    const getProjectImageSrc = (project) => {
        if (Object.prototype.hasOwnProperty.call(resolvedProjectImages, project.id)) {
            return resolvedProjectImages[project.id] || './images/projName.svg';
        }
        return getLegacyBlueprintUrl(project?.blueprint) || './images/projName.svg';
    };

    const handleDownloadProject = async (project) => {
        if (downloadingProjectId === project.id) return;
        setDownloadingProjectId(project.id);
        try {
            let source = null;
            try {
                const response = await getProjectAssetDetails({ id: project.id, includeBlueprintData: true });
                const projectDetails = response.data?.data?.projectData;
                source = projectDetails?.blueprintDataUrl || projectDetails?.blueprint || null;
            } catch {
                // Older and SVG-backed records may not support the inline image response.
            }
            source = source || resolvedProjectImages[project.id] || getLegacyBlueprintUrl(project?.blueprint);
            if (!source) throw new Error('This project does not have a downloadable image.');
            await make4KJpeg(source, project.projectName);
        } catch (error) {
            toast.error(error?.message || 'Could not download the project as a 4K JPG.');
        } finally {
            setDownloadingProjectId(null);
        }
    };

    const planName = subscriptionLoading ? 'Loading…' : getActivePlanName(subscription);

    useEffect(() => {
        if (!isProfilePreviewOpen) return undefined;

        const previousOverflow = document.body.style.overflow;
        const handleKeyDown = (event) => {
            if (event.key === 'Escape') setIsProfilePreviewOpen(false);
        };
        document.body.style.overflow = 'hidden';
        window.addEventListener('keydown', handleKeyDown);

        return () => {
            document.body.style.overflow = previousOverflow;
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [isProfilePreviewOpen]);

    const handleRange = (startDate, endDate) => {
        console.log("startDate", startDate);
        console.log("endDate", endDate);
        setDateRange({ startDate, endDate });
    };

    return (
        <div className="content">
            <div className="main-content">
                <div className="header-button">
                    <div>
                        <h2 className="heading-content">Project Management</h2>
                        <p className="text-content">Manage your DreamDraper platform</p>
                    </div>
                    <button className="back-btn" onClick={() => onBack()}><img src="./images/btn-back.svg" className="arrow-back" /> Back</button>
                </div>
                <div className="project-owner-card">
                    <button
                        type="button"
                        className="project-owner-avatar-button"
                        aria-label={`Open ${userDaitles?.name || 'user'} profile picture`}
                        onClick={() => setIsProfilePreviewOpen(true)}
                    >
                        <img
                            src={profileImageSrc}
                            alt="User profile"
                            className="project-owner-avatar"
                            onError={(event) => {
                                event.currentTarget.onerror = null;
                                event.currentTarget.src = './images/images/no-profile-picture.svg';
                            }}
                        />
                    </button>
                    <div className="project-owner-content">
                        <div className="project-owner-heading">
                            <div className="project-owner-identity">
                                <p className="project-owner-eyebrow">Account owner</p>
                                <h3 className="project-owner-name">{userDaitles?.name || 'Unknown user'}</h3>
                            </div>
                            <div className="project-owner-subscription">
                                <span className="project-owner-subscription-label">Subscription</span>
                                <span
                                    className={`project-owner-plan ${planName === 'Free' ? 'is-free' : ''} ${subscriptionLoading ? 'is-loading' : ''}`}
                                    title={planName}
                                >
                                    <span className="project-owner-plan-dot" aria-hidden="true" />
                                    <span>{planName}</span>
                                </span>
                            </div>
                        </div>
                        <div className="project-owner-contact-grid">
                            <div className="project-owner-contact">
                                <span className="project-owner-contact-label">Phone</span>
                                <span className="project-owner-contact-value">{userDaitles?.phone || 'Not provided'}</span>
                            </div>
                            <div className="project-owner-contact">
                                <span className="project-owner-contact-label">Email</span>
                                <span className="project-owner-contact-value">{userDaitles?.email || 'Not provided'}</span>
                            </div>
                        </div>
                    </div>
                </div>

                {isProfilePreviewOpen && (
                    <div
                        className="profile-image-lightbox"
                        role="presentation"
                        onClick={() => setIsProfilePreviewOpen(false)}
                    >
                        <div
                            className="profile-image-lightbox-content"
                            role="dialog"
                            aria-modal="true"
                            aria-label={`${userDaitles?.name || 'User'} profile picture`}
                            onClick={(event) => event.stopPropagation()}
                        >
                            <button
                                type="button"
                                className="profile-image-lightbox-close"
                                aria-label="Close profile picture"
                                title="Close"
                                onClick={() => setIsProfilePreviewOpen(false)}
                            >
                                ×
                            </button>
                            <img
                                src={profileImageSrc}
                                alt={`${userDaitles?.name || 'User'} profile`}
                                className="profile-image-lightbox-image"
                                onError={(event) => {
                                    event.currentTarget.onerror = null;
                                    event.currentTarget.src = './images/images/no-profile-picture.svg';
                                }}
                            />
                        </div>
                    </div>
                )}

                <div className="table-content">
                    <div className="content-header">
                        {/* <div className="search-align">
                            <img src="./images/search.svg" className="magnify" alt='search icon' />
                            <input type="text" placeholder="Search project.." className="search-content" onChange={(e) => setSearchText(e.target.value)} />
                        </div> */}
                        <SearchBox search={searchText} setSearch={setSearchText} placeholder="Search all project details" />

                        <div className="content-right">
                            <div className="dropdown">
                                <p className="projectCounts">Project Count: {filteredData?.length}</p>
                            </div>
                            {/* <img className="datepicker" src="./images/datepicker.svg" /> */}
                            <MyPicker handleDateFilter={handleRange} />
                        </div>
                    </div>
                    <div className="user-data">
                        {loading ? (
                            <p>Loading...</p>
                        ) : currentItems.length > 0 ? (
                            Array.from(
                                { length: Math.ceil(currentItems.length / 3) },
                                (_, rowIndex) => {
                                    const start = rowIndex * 3;
                                    const rowProjects = currentItems.slice(start, start + 3);
                                    const placeholders = Array(3 - rowProjects.length).fill(null);
                                    return (
                                        <div
                                            className="user-container"
                                            key={rowIndex}
                                            style={{
                                                display: "flex",
                                                justifyContent: "space-between",
                                            }}
                                        >
                                            {rowProjects.map((project) => (
                                                <div className="nameBlock-body"
                                                    key={project.id}
                                                    style={{
                                                        width: "32%",
                                                        justifyContent: "space-between"
                                                    }}>
                                                    <div
                                                        className="nameBlock-items"
                                                        style={{ display: "flex", gap: "10px" }}
                                                    >
                                                        <img
                                                            src={getProjectImageSrc(project)}
                                                            alt={`${project.projectName || 'Project'} thumbnail`}
                                                            onError={(event) => {
                                                                event.currentTarget.onerror = null;
                                                                event.currentTarget.src = './images/projName.svg';
                                                            }}
                                                            style={{ objectFit: 'cover', borderRadius: '4px' }}
                                                        />

                                                        <div className="details-user">
                                                            <p className="users-name">{project.projectName}</p>
                                                            <p className="user-detail">
                                                                ID: #{project.uuid}
                                                            </p>
                                                            <p className="user-detail">
                                                                Created: {new Date(project.createdAt).toLocaleDateString()}
                                                            </p>
                                                        </div>
                                                    </div>

                                                    <button
                                                        type="button"
                                                        className="bg-transparent border-0 p-0"
                                                        aria-label={`Download ${project.projectName || 'project'} as 4K JPG`}
                                                        title={downloadingProjectId === project.id ? 'Preparing JPG…' : 'Download 4K JPG'}
                                                        disabled={downloadingProjectId === project.id}
                                                        onClick={() => handleDownloadProject(project)}
                                                    >
                                                        <img
                                                            src="./images/dwnload-icon.svg"
                                                            className="new-download"
                                                            alt="Download 4K JPG"
                                                            style={{
                                                                width: "22px",
                                                                cursor: downloadingProjectId === project.id ? "wait" : "pointer",
                                                                opacity: downloadingProjectId === project.id ? 0.5 : 1,
                                                            }}
                                                        />
                                                    </button>

                                                </div>
                                            ))}
                                            {placeholders.map((_, i) => (
                                                <div
                                                    key={`empty-${i}`}
                                                    style={{
                                                        width: "32%",
                                                        visibility: "hidden"
                                                    }}
                                                />
                                            ))}
                                        </div>
                                    );
                                }
                            )
                        ) : (
                            <p
                                style={{
                                    textAlign: "center",
                                    marginTop: "20px",
                                    color: "#999",
                                    fontSize: "16px"
                                }}
                            >
                                No projects found.
                            </p>
                        )}
                        <Pagination
                            currentPage={currentPage}
                            totalItems={totalItems}
                            itemsPerPage={itemsPerPage}
                            onPageChange={setCurrentPage}
                        />
                    </div>
                </div>
            </div>
        </div>
    )
}

export default ProjectDaitles
