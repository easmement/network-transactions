package com.jvodev.networktransactions.web;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.jvodev.networktransactions.service.NetworkTransactionService;
import com.jvodev.networktransactions.web.dto.Dtos.DashboardSummary;
import com.jvodev.networktransactions.web.dto.Dtos.HourlyCount;

@RestController
@RequestMapping("/api/stats")
public class StatsController {

    private final NetworkTransactionService service;

    public StatsController(NetworkTransactionService service) {
        this.service = service;
    }

    /** Time series of requests per hour, e.g. {@code /api/stats/requests-per-hour?hours=48&clientId=3}. */
    @GetMapping("/requests-per-hour")
    public List<HourlyCount> requestsPerHour(@RequestParam(defaultValue = "48") int hours,
                                             @RequestParam(required = false) Long clientId) {
        return service.requestsPerHour(Math.clamp(hours, 1, 24 * 31), clientId);
    }

    @GetMapping("/summary")
    public DashboardSummary summary() {
        return service.summary();
    }
}
