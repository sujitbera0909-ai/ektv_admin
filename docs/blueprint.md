# **App Name**: StreamFlow Admin

## Core Features:

- Dashboard Overview: Displays key metrics like Total Users, Active, Expired, Pending, Denied Users, Total Packages, Channels, and Monthly Revenue in an intuitive, at-a-glance format.
- User Management: Comprehensive listing and management of users, including MAC addresses, status (Pending, Expired, Active, Denied), expiry dates, and package details. Provides actions for CRUD operations, status changes, and MAC address swapping for existing users.
- Package Configuration: Allows administrators to define, add, and edit subscription packages, specifying Package Name, Price, Validity in days, and associating multiple channels.
- Channel Management: Handles the listing, creation, and editing of all available channels, including specifying Channel Name, multiple Stream URLs (with optional DRM configurations), selecting a Category, and providing a Channel Logo URL.
- Category Management: Facilitates the organization of channels by allowing administrators to view, add, and edit channel category names.
- Secure Admin Authentication: Implements a robust Firebase-based authentication system for secure admin login and management of user access.
- AI-Powered Channel Description Tool: A generative AI tool that automatically suggests and crafts compelling channel descriptions based on the channel name and category, saving time in content population.

## Style Guidelines:

- Primary interactive color: A vibrant yet professional purple-blue (`#8259EB`), symbolizing depth and advanced technology. This color provides a striking contrast for key elements against a darker background.
- Background color: A deep, subtly purplish charcoal (`#17171A`), designed to be calming and provide optimal contrast for textual and interactive elements in a predominantly dark mode interface.
- Accent color: A lively sky blue (`#87CBFC`), chosen to highlight critical notifications, selected states, and secondary actions, offering an analogous yet distinct pop against the primary colors.
- Headline and body font: 'Inter' (sans-serif), a highly legible and modern typeface well-suited for displaying extensive data and ensuring clarity across various screen sizes typical of an admin dashboard.
- Utilize a consistent suite of professional, minimalist vector icons with a clean, modern aesthetic. Icons should clearly communicate actions (e.g., edit, delete, add) and visually differentiate between various user statuses and system states.
- Adopt a fluid and responsive dashboard-style layout, meticulously optimized for both desktop and mobile viewing. Emphasize clean, well-organized data tables with intuitive search and filtering, alongside streamlined forms for all creation and editing functionalities to enhance administrative efficiency.
- Integrate subtle and smooth transition animations for navigation, modal interactions, and system feedback. These animations should enhance the modern user experience without distracting from the primary administrative tasks, contributing to a fluid and professional interface.