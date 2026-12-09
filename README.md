# Everything Everywhere All At Risk - Exploring Disaster Risk Across the United States

Manas Subbaraman

## Description

I developed an interactive geospatial visualization exploring natural disaster risk across the United States. Using FEMA's National Risk Index (NRI) and demographic data from the American Community Survey (ACS) 2024 5-Year Estimates, the visualization examines how disaster risk varies geographically, which hazards contribute to that risk, and how risk intersects with social vulnerability and community resilience.

The visualization is an interactive county-level map of the 50 states. Users can switch between overall risk and 18 individual hazards, and between four metrics: Risk Score, Expected Annual Loss, Social Vulnerability, and Community Resilience. The legend shows the range of values in each FEMA rating category and doubles as a filter, so users can isolate counties by severity. It also separates counties where a hazard does not apply from counties where data is unavailable.

Clicking a state opens a county-level map of that state, and selecting a county displays its risk profile and a bar chart of demographic characteristics (seniors, youth, disability, poverty, households without a vehicle, and unemployment) compared with national rates.

My goal is to make disaster-risk data more accessible and to encourage users to explore how natural hazards and socioeconomic conditions interact across American communities, while being clear that FEMA's ratings are relative comparisons between counties and not predictions.

The visualization was built with D3.js (v7), TopoJSON, HTML, CSS, and JavaScript.

![Alt text](images/Final_Draft_Screenshot.png)

## Data Sources

Federal Emergency Management Agency. (2025). National Risk Index (Version [1.20]) [Data set]. https://hazards.fema.gov/nri/

U.S. Census Bureau. (2025). American Community Survey 5-year estimates, 2020-2024 [Data set]. https://data.census.gov
